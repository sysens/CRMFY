import { NextRequest, NextResponse } from 'next/server'
import { generateCsrfToken, setCsrfCookie } from '@/lib/server/csrf'
import { checkRateLimit, getIP, getRateLimitHeaders } from '@/lib/server/rate-limit'

export async function GET(req: NextRequest) {
  const ip = getIP(req)
  const rateLimitResult = await checkRateLimit(`csrf:${ip}`, {
    windowMs: 60 * 1000, // 1 minute
    maxRequests: 10,
    keyPrefix: 'ratelimit:csrf'
  })
  
  const headers = getRateLimitHeaders(rateLimitResult)
  
  if (!rateLimitResult.allowed) {
    return NextResponse.json(
      { error: 'Too many requests' },
      { status: 429, headers }
    )
  }

  const token = generateCsrfToken()
  await setCsrfCookie(token)
  
  return NextResponse.json({ csrfToken: token }, { headers })
}
