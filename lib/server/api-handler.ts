import { NextRequest, NextResponse } from "next/server"
import { getAuth, AuthContext } from "./auth"
import { handleApiError, unauthorized, noWorkspace, rateLimited, forbidden } from "./response"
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
    try {
      if (options?.rateLimit) {
        const ip = getIP(req)
        const rl = await rateLimit({
          key: `api:${req.nextUrl.pathname}:${ip}`,
          ...options.rateLimit
        })
        if (!rl.isAllowed) {
          return rateLimited(rl.retryAfter)
        }
      }

      const auth = await getAuth(req)
      if (!auth) {
        return unauthorized()
      }
      if (!auth.workspace) {
        return noWorkspace()
      }

      const requireCsrf = options?.requireCsrf ?? true
      if (requireCsrf && isMutatingMethod(req.method)) {
        if (!validateCsrfToken(req)) {
          logger.warn({ userId: auth.user.id, path: req.nextUrl.pathname }, "CSRF validation failed")
          return forbidden("Invalid CSRF token")
        }
      }

      if (options?.requiredPermission && auth.membership) {
        if (!hasPermission(auth.membership.role, options.requiredPermission)) {
          logger.warn({ 
            userId: auth.user.id, 
            permission: options.requiredPermission,
            role: auth.membership.role 
          }, "Permission denied")
          return forbidden(`Missing permission: ${options.requiredPermission}`)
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
      return await handler(req, authenticatedAuth, params)
    } catch (error) {
      return handleApiError(error, "withAuth")
    }
  }
}

export function withOptionalAuth<T = unknown>(
  handler: (req: NextRequest, auth: AuthContext | null, params?: T) => Promise<NextResponse>
) {
  return async (req: NextRequest, context?: { params: Promise<T> }) => {
    try {
      const auth = await getAuth(req)
      const params = context?.params ? await context.params : undefined
      return await handler(req, auth, params)
    } catch (error) {
      return handleApiError(error, "withOptionalAuth")
    }
  }
}

export function withPublic(handler: PublicRouteHandler, options?: { rateLimit?: { limit: number; windowSeconds: number } }) {
  return async (req: NextRequest) => {
    try {
      if (options?.rateLimit) {
        const rl = await rateLimit({
          key: `public:${req.nextUrl.pathname}`,
          ...options.rateLimit
        })
        if (!rl.isAllowed) {
          return rateLimited(rl.retryAfter)
        }
      }

      return await handler(req)
    } catch (error) {
      return handleApiError(error, "withPublic")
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
