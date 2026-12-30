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
import { handleApiError, unauthorized, noWorkspace, rateLimited, forbidden, localizeErrorResponse, moduleDisabled } from "./responses"
import { logger } from "./logger"
import { validateCsrfToken, isMutatingMethod } from "./csrf"
import { rateLimit, getIP } from "./rate-limit"
import { getIsolatedPrisma, WorkspaceScopedPrisma, runWithDbRequestScope } from "./db"
import { hasPermissionForAuth, Permission } from "./permissions"
import { isWorkspaceModuleEnabled } from "./workspace-settings"
import { WORKSPACE_MODULES, type WorkspaceModuleKey } from "@/lib/shared/workspace-modules"

export type AuthenticatedContext = AuthContext & {
  workspace: NonNullable<AuthContext["workspace"]>
  member: NonNullable<AuthContext["membership"]>
  db: WorkspaceScopedPrisma
}

type RouteContext<T = Record<string, never>> = {
  params: Promise<T>
}

type AuthRoute<T = Record<string, never>> = {
  (req: NextRequest): Promise<NextResponse>
  (req: NextRequest, context: RouteContext<T>): Promise<NextResponse>
}

type RouteHandler<T = Record<string, never>> = (
  req: NextRequest,
  auth: AuthenticatedContext,
  params: T
) => Promise<NextResponse>

type PublicRouteHandler = (req: NextRequest) => Promise<NextResponse>

interface AuthOptions {
  requireCsrf?: boolean
  rateLimit?: { limit: number; windowSeconds: number }
  requiredPermission?: Permission
  /** Sohaga xos ixtiyoriy modul (masalan "education") — o'chiq bo'lsa 403 MODULE_DISABLED */
  requiredModule?: WorkspaceModuleKey
}

export function withAuth<T = Record<string, never>>(
  handler: RouteHandler<T>,
  options?: AuthOptions
): AuthRoute<T> {
  return (async (req: NextRequest, context?: RouteContext<T>) => {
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
        const csrf = await validateCsrfToken(req)
        if (!csrf.valid) {
          logger.warn({ userId: auth.user.id, path: req.nextUrl.pathname }, "CSRF validation failed")
          response = forbidden("Invalid CSRF token")
          return response
        }
      }

      if (!auth.membership) {
        response = forbidden("Missing workspace membership")
        return response
      }

      if (options?.requiredModule) {
        if (!(await isWorkspaceModuleEnabled(auth.workspace.id, options.requiredModule))) {
          response = moduleDisabled(WORKSPACE_MODULES[options.requiredModule].label)
          return response
        }
      }

      if (options?.requiredPermission) {
        if (!(await hasPermissionForAuth(auth, options.requiredPermission))) {
          logger.warn({
            userId: auth.user.id,
            permission: options.requiredPermission,
            role: auth.membership.role
          }, "Permission denied")
          response = forbidden(`Missing permission: ${options.requiredPermission}`)
          return response
        }
      }

      const params = context ? await context.params : ({} as T)
      const db = getIsolatedPrisma(auth.workspace.id)

      const authenticatedAuth: AuthenticatedContext = {
        ...auth,
        workspace: auth.workspace,
        member: auth.membership!,
        db,
      }
      response = await localizeErrorResponse(await runWithDbRequestScope(
        { workspaceId: auth.workspace.id },
        () => handler(req, authenticatedAuth, params)
      ))
      return response
    } catch (error) {
      response = handleApiError(error, "withAuth")
      return response
    } finally {
      const duration = Math.round(performance.now() - start)
      logger.info({
        type: "http_request",
        method: req.method,
        path: req.nextUrl.pathname,
        statusCode: response?.status || 500,
        durationMs: duration,
        userId,
      })
    }
  }) as AuthRoute<T>
}

export function withOptionalAuth<T = Record<string, never>>(
  handler: (req: NextRequest, auth: AuthContext | null, params: T) => Promise<NextResponse>
): AuthRoute<T> {
  return (async (req: NextRequest, context?: RouteContext<T>) => {
    const start = performance.now()
    let response: NextResponse | undefined

    try {
      const auth = await getAuth(req)
      const params = context ? await context.params : ({} as T)
      if (auth?.workspace) {
        response = await runWithDbRequestScope(
          { workspaceId: auth.workspace.id },
          () => handler(req, auth, params)
        )
      } else {
        response = await handler(req, auth, params)
      }
      response = await localizeErrorResponse(response)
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
  }) as AuthRoute<T>
}

export function withPublic(handler: PublicRouteHandler, options?: { rateLimit?: { limit: number; windowSeconds: number } }) {
  return async (req: NextRequest) => {
    const start = performance.now()
    let response: NextResponse | undefined

    try {
      if (options?.rateLimit) {
        const ip = getIP(req)
        const rl = await rateLimit({
          key: `public:${req.nextUrl.pathname}:${ip}`,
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
