import { NextRequest, NextResponse } from "next/server"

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

const defaultCookieOptions: CookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "strict",
  path: "/",
}

export function setSessionCookie(
  res: NextResponse,
  sessionId: string,
  expiresAt: Date
): void {
  res.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: sessionId,
    ...defaultCookieOptions,
    expires: expiresAt,
  })
}

export function setRefreshCookie(
  res: NextResponse,
  token: string,
  expiresAt: Date
): void {
  res.cookies.set({
    name: REFRESH_COOKIE_NAME,
    value: token,
    ...defaultCookieOptions,
    expires: expiresAt,
  })
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: "",
    ...defaultCookieOptions,
    expires: new Date(0),
  })
}

export function clearRefreshCookie(res: NextResponse): void {
  res.cookies.set({
    name: REFRESH_COOKIE_NAME,
    value: "",
    ...defaultCookieOptions,
    expires: new Date(0),
  })
}

export function clearAllAuthCookies(res: NextResponse): void {
  clearSessionCookie(res)
  clearRefreshCookie(res)
}

export function getSessionId(req: NextRequest): string | undefined {
  return req.cookies.get(SESSION_COOKIE_NAME)?.value
}

export function getRefreshToken(req: NextRequest): string | undefined {
  return req.cookies.get(REFRESH_COOKIE_NAME)?.value
}
