import { createHash } from "node:crypto"
import { cookies, headers } from "next/headers"
import { getRedisSession, extendSession, CachedSession } from "./redis-session"
import { SESSION_COOKIE_NAME } from "./cookies"
import { extractRequestContext, isRequestContextCompatible } from "./request-context"

const REQUEST_AUTH_CACHE = new Map<string, { data: ServerAuthResult; timestamp: number }>()
const CACHE_TTL_MS = 5000

export interface ServerAuthResult {
  isAuthenticated: boolean
  session: CachedSession["session"] | null
  user: CachedSession["user"] | null
  workspace: CachedSession["workspace"] | null
  membership: CachedSession["membership"] | null
}

function getRequestContextFingerprint(context: ReturnType<typeof extractRequestContext>): string {
  return createHash("sha256")
    .update(`${context.ipAddress}|${context.userAgent}`)
    .digest("hex")
    .slice(0, 16)
}

function getCacheKey(
  sessionId: string,
  context: ReturnType<typeof extractRequestContext>
): string {
  return `auth:${sessionId}:${getRequestContextFingerprint(context)}`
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
  const cacheKey = getCacheKey(sessionId, currentContext)
  const now = Date.now()
  const cached = REQUEST_AUTH_CACHE.get(cacheKey)
  
  if (cached && (now - cached.timestamp) < CACHE_TTL_MS) {
    return cached.data
  }

  const redisSession = await getRedisSession(sessionId)

  if (!redisSession) {
    REQUEST_AUTH_CACHE.delete(cacheKey)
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
    REQUEST_AUTH_CACHE.delete(cacheKey)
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

  REQUEST_AUTH_CACHE.set(cacheKey, { data: result, timestamp: now })

  if (REQUEST_AUTH_CACHE.size > 1000) {
    const entries = Array.from(REQUEST_AUTH_CACHE.entries())
    const oldEntries = entries.filter(([, v]) => (now - v.timestamp) > CACHE_TTL_MS)
    oldEntries.forEach(([k]) => REQUEST_AUTH_CACHE.delete(k))
  }

  return result
}

export function clearAuthCache(sessionId?: string) {
  if (sessionId) {
    const prefix = `auth:${sessionId}:`
    for (const cacheKey of REQUEST_AUTH_CACHE.keys()) {
      if (cacheKey.startsWith(prefix)) {
        REQUEST_AUTH_CACHE.delete(cacheKey)
      }
    }
    return
  }

  REQUEST_AUTH_CACHE.clear()
}
