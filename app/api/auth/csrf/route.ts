import { NextRequest, NextResponse } from 'next/server'
import {
  CSRF_TOKEN_NAME,
  generateCsrfToken,
  isValidCsrfTokenFormat,
  setCsrfCookieOnResponse,
} from '@/lib/server/csrf'
import { checkRateLimit, getIP, getRateLimitHeaders, resolveRateLimitOnError } from '@/lib/server/rate-limit'

export async function GET(req: NextRequest) {
  const existingToken = req.cookies.get(CSRF_TOKEN_NAME)?.value
  if (existingToken && isValidCsrfTokenFormat(existingToken)) {
    return NextResponse.json(
      { csrfToken: existingToken },
      {
        headers: {
          'Cache-Control': 'no-store, max-age=0',
        },
      },
    )
  }

  const ip = getIP(req)
  const userAgent = req.headers.get('user-agent')?.trim() || 'unknown-agent'
  const identifier = ip === 'unknown' ? `unknown:${userAgent}` : ip
  const maxRequests = process.env.NODE_ENV === 'production' ? 120 : 1000
  const rateLimitResult = await checkRateLimit(`csrf:${identifier}`, {
    windowMs: 60 * 1000, // 1 minute
    maxRequests,
    keyPrefix: 'ratelimit:csrf',
    onError: resolveRateLimitOnError('deny'),
  })
  
  const headers = getRateLimitHeaders(rateLimitResult)
  
  if (!rateLimitResult.allowed) {
    return NextResponse.json(
      { error: 'Too many requests' },
      { status: 429, headers }
    )
  }

  const token = generateCsrfToken()
  const res = NextResponse.json(
    { csrfToken: token },
    {
      headers: {
        ...headers,
        'Cache-Control': 'no-store, max-age=0',
      },
    },
  )
  setCsrfCookieOnResponse(res, token, req)
  return res
}
