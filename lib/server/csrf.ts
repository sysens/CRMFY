import crypto from 'crypto'
import { cookies } from 'next/headers'
import { NextRequest } from 'next/server'
import { logger } from './logger'
import { shouldUseSecureCookies } from './auth/cookies'

export const CSRF_TOKEN_NAME = 'csrf_token'
export const CSRF_HEADER_NAME = 'x-csrf-token'
const CSRF_TOKEN_TTL = 60 * 60 * 24
const CSRF_TOKEN_PATTERN = /^[a-f0-9]{64}$/i

export function generateCsrfToken(): string {
  return crypto.randomBytes(32).toString('hex')
}

export function isValidCsrfTokenFormat(token: string): boolean {
  return CSRF_TOKEN_PATTERN.test(token)
}

export async function getCsrfToken(): Promise<string> {
  const cookieStore = await cookies()
  let token = cookieStore.get(CSRF_TOKEN_NAME)?.value

  if (!token) {
    token = generateCsrfToken()
  }

  return token
}

export async function setCsrfCookie(token: string, req?: NextRequest): Promise<void> {
  const cookieStore = await cookies()
  cookieStore.set(CSRF_TOKEN_NAME, token, {
    httpOnly: true,
    secure: shouldUseSecureCookies(req),
    sameSite: 'strict',
    path: '/',
    maxAge: CSRF_TOKEN_TTL,
  })
}

export async function regenerateCsrfToken(): Promise<string> {
  const newToken = generateCsrfToken()
  await setCsrfCookie(newToken)
  return newToken
}

export function setCsrfCookieOnResponse(
  res: import('next/server').NextResponse,
  token: string,
  req?: NextRequest
): void {
  res.cookies.set(CSRF_TOKEN_NAME, token, {
    httpOnly: true,
    secure: shouldUseSecureCookies(req),
    sameSite: 'strict',
    path: '/',
    maxAge: CSRF_TOKEN_TTL,
  })
}

export async function clearCsrfToken(): Promise<void> {
  const cookieStore = await cookies()
  cookieStore.delete(CSRF_TOKEN_NAME)
}

interface CsrfValidationResult {
  valid: boolean
  reason?: 'missing_header' | 'missing_cookie' | 'length_mismatch' | 'token_mismatch'
}

export async function validateCsrfToken(req: NextRequest): Promise<CsrfValidationResult> {
  // Try to get token from header first
  let headerToken = req.headers.get(CSRF_HEADER_NAME)

  const contentType = req.headers.get('content-type') || ''
  const cookieToken = req.cookies.get(CSRF_TOKEN_NAME)?.value

  // If no header token, try to get from FormData (for file uploads)
  if (!headerToken) {
    if (contentType.includes('multipart/form-data')) {
      try {
        // Clone the request to avoid consuming the body
        const clonedReq = req.clone()
        const formData = await clonedReq.formData()
        const formToken = formData.get('csrfToken')
        if (typeof formToken === 'string') {
          headerToken = formToken
        }
      } catch {
        logger.warn(
          { method: req.method, path: req.nextUrl.pathname },
          "[CSRF] FormData parsing failed while reading csrfToken"
        )
      }
    }
  }

  if (!headerToken) {
    logger.warn({ ip: req.headers.get('x-forwarded-for') || 'unknown', method: req.method, path: req.nextUrl.pathname }, "[CSRF] Validation failed: Missing header token")
    return { valid: false, reason: 'missing_header' }
  }

  if (!cookieToken) {
    logger.warn({ ip: req.headers.get('x-forwarded-for') || 'unknown', method: req.method, path: req.nextUrl.pathname }, "[CSRF] Validation failed: Missing cookie token")
    return { valid: false, reason: 'missing_cookie' }
  }

  if (headerToken.length !== cookieToken.length) {
    logger.warn({ ip: req.headers.get('x-forwarded-for') || 'unknown', method: req.method, path: req.nextUrl.pathname }, "[CSRF] Validation failed: Token length mismatch")
    return { valid: false, reason: 'length_mismatch' }
  }

  try {
    const isValid = crypto.timingSafeEqual(
      Buffer.from(headerToken),
      Buffer.from(cookieToken)
    )
    
    if (!isValid) {
      logger.warn({ ip: req.headers.get('x-forwarded-for') || 'unknown', method: req.method, path: req.nextUrl.pathname }, "[CSRF] Validation failed: Token mismatch")
      return { valid: false, reason: 'token_mismatch' }
    }
    
    return { valid: true }
  } catch {
    logger.error({ ip: req.headers.get('x-forwarded-for') || 'unknown', method: req.method, path: req.nextUrl.pathname }, "[CSRF] Validation error")
    return { valid: false, reason: 'token_mismatch' }
  }
}

export async function validateCsrfTokenSimple(req: NextRequest): Promise<boolean> {
  const result = await validateCsrfToken(req)
  return result.valid
}

export function isMutatingMethod(method: string): boolean {
  return ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method.toUpperCase())
}
