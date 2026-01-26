/**
 * API Handler Module
 * 
 * Bu modul API routelar uchun markazlashtirilgan middleware'larni taqdim etadi.
 * Barcha API routelar ushbu wrapper'lar orqali autentifikatsiya, 
 * avtorizatsiya, CSRF himoyasi va rate limiting ni qo'llaydi.
 * 
 * @example
 * ```typescript
 * // Protected route with workspace scope
 * export const GET = withAuth(async (req, auth) => {
 *   const data = await service.getData(auth.workspace.id)
 *   return jsonSuccess({ data })
 * })
 * 
 * // Public route with rate limiting
 * export const POST = withPublic(async (req) => {
 *   return jsonSuccess({ message: "ok" })
 * }, { rateLimit: { limit: 10, windowSeconds: 60 } })
 * ```
 */

import { NextRequest, NextResponse } from "next/server"
import { getAuth, AuthContext } from "./auth"
import { handleApiError, unauthorized, noWorkspace, rateLimited, forbidden } from "./responses"
import { logger } from "./logger"
import { validateCsrfToken, isMutatingMethod } from "./csrf"
import { rateLimit, getIP } from "./rate-limit"
import { getIsolatedPrisma, WorkspaceScopedPrisma } from "./db"
import { hasPermission, Permission } from "./permissions"

export type AuthenticatedContext = AuthContext & {
  workspace: NonNullable<AuthContext["workspace"]>
  member: NonNullable<AuthContext["membership"]>
  db: WorkspaceScopedPrisma
}

type RouteHandler<T = unknown> = (
  req: NextRequest,
  auth: AuthenticatedContext,
  params?: T
) => Promise<NextResponse>

type PublicRouteHandler = (req: NextRequest) => Promise<NextResponse>

interface AuthOptions {
  requireCsrf?: boolean
  rateLimit?: { limit: number; windowSeconds: number }
  requiredPermission?: Permission
}

export function withAuth<T = unknown>(handler: RouteHandler<T>, options?: AuthOptions) {
  return async (req: NextRequest, context?: { params: Promise<T> }) => {
    const start = performance.now()
    let userId: string | undefined
    let response: NextResponse | undefined

    try {
      if (options?.rateLimit) {
        const ip = getIP(req)
        const rl = await rateLimit({
          key: `api:${req.nextUrl.pathname}:${ip}`,
          ...options.rateLimit
        })
        if (!rl.isAllowed) {
          response = rateLimited(rl.retryAfter || 60)
          return response
        }
      }

      const auth = await getAuth(req)
      if (!auth) {
        response = unauthorized()
        return response
      }
      userId = auth.user.id

      if (!auth.workspace) {
        response = noWorkspace()
        return response
      }

      const requireCsrf = options?.requireCsrf ?? true
      if (requireCsrf && isMutatingMethod(req.method)) {
        if (!validateCsrfToken(req)) {
          logger.warn({ userId: auth.user.id, path: req.nextUrl.pathname }, "CSRF validation failed")
          response = forbidden("Invalid CSRF token")
          return response
        }
      }

      if (options?.requiredPermission && auth.membership) {
        if (!hasPermission(auth.membership.role, options.requiredPermission)) {
          logger.warn({
            userId: auth.user.id,
            permission: options.requiredPermission,
            role: auth.membership.role
          }, "Permission denied")
          response = forbidden(`Missing permission: ${options.requiredPermission}`)
          return response
        }
      }

      const params = context?.params ? await context.params : undefined
      const db = getIsolatedPrisma(auth.workspace.id)

      const authenticatedAuth: AuthenticatedContext = {
        ...auth,
        workspace: auth.workspace,
        member: auth.membership!,
        db,
      }
      response = await handler(req, authenticatedAuth, params)
      return response
    } catch (error) {
      response = handleApiError(error, "withAuth")
      return response
    } finally {
      const duration = Math.round(performance.now() - start)
      // Log request via imported logRequest function (we need to import it properly if not already)
      // But api-handler imports `logger` object, not `logRequest`. 
      // We need to import `logRequest` from "./logger".
      // Since I cannot change imports in this block easily without replacing whole file or multi-replace,
      // I will assume explicit logRequest import is added or I use logger.info manually here matching logRequest signature.
      // Actually logRequest is exported from logger.ts. I should check imports first. 
      // Step 880 showed `import { logger } from "./logger"`. using logger.info is safer if I don't update imports.
      // But logRequest logic is: { type: "http_request", method, path, statusCode, durationMs, userId }

      logger.info({
        type: "http_request",
        method: req.method,
        path: req.nextUrl.pathname,
        statusCode: response?.status || 500,
        durationMs: duration,
        userId,
      })
    }
  }
}

export function withOptionalAuth<T = unknown>(
  handler: (req: NextRequest, auth: AuthContext | null, params?: T) => Promise<NextResponse>
) {
  return async (req: NextRequest, context?: { params: Promise<T> }) => {
    const start = performance.now()
    let response: NextResponse | undefined

    try {
      const auth = await getAuth(req)
      const params = context?.params ? await context.params : undefined
      response = await handler(req, auth, params)
      return response
    } catch (error) {
      response = handleApiError(error, "withOptionalAuth")
      return response
    } finally {
      const duration = Math.round(performance.now() - start)
      logger.info({
        type: "http_request",
        method: req.method,
        path: req.nextUrl.pathname,
        statusCode: response?.status || 500,
        durationMs: duration,
      })
    }
  }
}

export function withPublic(handler: PublicRouteHandler, options?: { rateLimit?: { limit: number; windowSeconds: number } }) {
  return async (req: NextRequest) => {
    const start = performance.now()
    let response: NextResponse | undefined

    try {
      if (options?.rateLimit) {
        const rl = await rateLimit({
          key: `public:${req.nextUrl.pathname}`,
          ...options.rateLimit
        })
        if (!rl.isAllowed) {
          response = rateLimited(rl.retryAfter || 60)
          return response
        }
      }

      response = await handler(req)
      return response
    } catch (error) {
      response = handleApiError(error, "withPublic")
      return response
    } finally {
      const duration = Math.round(performance.now() - start)
      logger.info({
        type: "http_request",
        method: req.method,
        path: req.nextUrl.pathname,
        statusCode: response?.status || 500,
        durationMs: duration,
      })
    }
  }
}

export function createAuthenticatedHandler<T = unknown>(handler: RouteHandler<T>, options?: AuthOptions) {
  return withAuth(handler, options)
}

export function requireWorkspaceScope<T extends { workspaceId: string }>(
  workspaceId: string,
  where: Partial<T>
): T {
  return { ...where, workspaceId } as T
}
