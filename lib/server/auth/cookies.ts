import { NextRequest, NextResponse } from "next/server"
import { shouldTrustProxyHeaders } from "@/lib/server/rate-limit"

export const SESSION_COOKIE_NAME = "sid"
export const REFRESH_COOKIE_NAME = "rid"

interface CookieOptions {
  httpOnly?: boolean
  secure?: boolean
  sameSite?: "strict" | "lax" | "none"
  path?: string
  expires?: Date
  maxAge?: number
}

const LOCAL_HOST_PATTERN = /^(localhost|127\.0\.0\.1|::1)$/i
const PRIVATE_IP_PATTERN = /^(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3})$/

function parseBooleanEnv(value?: string): boolean | null {
  if (!value) return null
  const normalized = value.trim().toLowerCase()
  if (["1", "true", "yes", "on"].includes(normalized)) return true
  if (["0", "false", "no", "off"].includes(normalized)) return false
  return null
}

function extractHostName(hostHeader?: string | null): string | null {
  const rawHost = hostHeader?.split(",")[0]?.trim().toLowerCase()
  if (!rawHost) return null

  if (rawHost.startsWith("[")) {
    const closingIndex = rawHost.indexOf("]")
    return closingIndex > 0 ? rawHost.slice(1, closingIndex) : rawHost
  }

  const [host] = rawHost.split(":")
  return host || null
}

function isLocalOrPrivateHost(hostname: string): boolean {
  if (LOCAL_HOST_PATTERN.test(hostname)) return true
  if (PRIVATE_IP_PATTERN.test(hostname)) return true
  if (hostname.endsWith(".local")) return true
  return false
}

export function shouldUseSecureCookies(req?: NextRequest): boolean {
  const override = parseBooleanEnv(process.env.AUTH_COOKIE_SECURE)
  if (override !== null) return override

  if (process.env.NODE_ENV !== "production") {
    return false
  }

  if (req) {
    const trustedProxyHeaders = shouldTrustProxyHeaders(req)
    const trustedForwardedHost = trustedProxyHeaders
      ? req.headers.get("x-forwarded-host")
      : null
    const trustedForwardedProto = trustedProxyHeaders
      ? req.headers
          .get("x-forwarded-proto")
          ?.split(",")[0]
          ?.trim()
          ?.toLowerCase() ?? null
      : null
    const headerHost = extractHostName(trustedForwardedHost ?? req.headers.get("host"))
    const urlHost = req.nextUrl?.hostname?.toLowerCase() ?? null
    const hostName = headerHost ?? urlHost

    if (hostName && isLocalOrPrivateHost(hostName)) {
      return false
    }

    if (trustedForwardedProto === "https") return true
    if (trustedForwardedProto === "http") return false

    const requestProtocol = req.nextUrl?.protocol?.replace(":", "").toLowerCase()
    if (requestProtocol === "https") return true
    if (requestProtocol === "http") return false
  }

  const appUrl = process.env.APP_URL?.trim().toLowerCase()
  if (appUrl?.startsWith("http://")) {
    return false
  }

  return true
}

function getDefaultCookieOptions(req?: NextRequest): CookieOptions {
  return {
    httpOnly: true,
    secure: shouldUseSecureCookies(req),
    sameSite: "strict",
    path: "/",
  }
}

export function setSessionCookie(
  res: NextResponse,
  sessionId: string,
  expiresAt: Date,
  req?: NextRequest
): void {
  res.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: sessionId,
    ...getDefaultCookieOptions(req),
    expires: expiresAt,
  })
}

export function setRefreshCookie(
  res: NextResponse,
  token: string,
  expiresAt: Date,
  req?: NextRequest
): void {
  res.cookies.set({
    name: REFRESH_COOKIE_NAME,
    value: token,
    ...getDefaultCookieOptions(req),
    expires: expiresAt,
  })
}

export function clearSessionCookie(res: NextResponse, req?: NextRequest): void {
  res.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: "",
    ...getDefaultCookieOptions(req),
    expires: new Date(0),
  })
}

export function clearRefreshCookie(res: NextResponse, req?: NextRequest): void {
  res.cookies.set({
    name: REFRESH_COOKIE_NAME,
    value: "",
    ...getDefaultCookieOptions(req),
    expires: new Date(0),
  })
}

export function clearAllAuthCookies(res: NextResponse, req?: NextRequest): void {
  clearSessionCookie(res, req)
  clearRefreshCookie(res, req)
}

export function getSessionId(req: NextRequest): string | undefined {
  return req.cookies.get(SESSION_COOKIE_NAME)?.value
}

export function getRefreshToken(req: NextRequest): string | undefined {
  return req.cookies.get(REFRESH_COOKIE_NAME)?.value
}
