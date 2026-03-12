import { cookies, headers } from "next/headers"
import { getRedisSession, extendSession, CachedSession } from "./redis-session"
import { SESSION_COOKIE_NAME } from "./cookies"
import { extractRequestContext, isRequestContextCompatible } from "./request-context"

export interface ServerAuthResult {
  isAuthenticated: boolean
  session: CachedSession["session"] | null
  user: CachedSession["user"] | null
  workspace: CachedSession["workspace"] | null
  membership: CachedSession["membership"] | null
}

export async function getServerSideAuth(): Promise<ServerAuthResult> {
  const cookieStore = await cookies()
  const requestHeaders = await headers()
  const sessionId = cookieStore.get(SESSION_COOKIE_NAME)?.value

  if (!sessionId) {
    return {
      isAuthenticated: false,
      session: null,
      user: null,
      workspace: null,
      membership: null,
    }
  }

  const currentContext = extractRequestContext({ headers: requestHeaders })
  const now = Date.now()

  const redisSession = await getRedisSession(sessionId)

  if (!redisSession) {
    return {
      isAuthenticated: false,
      session: null,
      user: null,
      workspace: null,
      membership: null,
    }
  }
  const isContextValid = isRequestContextCompatible(
    {
      ipAddress: redisSession.session.ipAddress,
      userAgent: redisSession.session.userAgent,
    },
    currentContext
  )

  if (!isContextValid) {
    return {
      isAuthenticated: false,
      session: null,
      user: null,
      workspace: null,
      membership: null,
    }
  }

  const expiresAt = new Date(redisSession.session.expiresAt)
  const timeUntilExpiry = expiresAt.getTime() - now
  const ONE_HOUR = 60 * 60 * 1000

  if (timeUntilExpiry < ONE_HOUR) {
    extendSession(sessionId).catch(() => {})
  }

  const result: ServerAuthResult = {
    isAuthenticated: true,
    session: redisSession.session,
    user: redisSession.user,
    workspace: redisSession.workspace,
    membership: redisSession.membership,
  }

  return result
}

export function clearAuthCache(sessionId?: string) {
  void sessionId
}
