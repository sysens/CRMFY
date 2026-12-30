import { NextRequest, NextResponse } from 'next/server'
import { getAuth } from '@/lib/server/auth'
import { checkRateLimit, getIP, getRateLimitHeaders, resolveRateLimitOnError } from '@/lib/server/rate-limit'
import { logger } from '@/lib/server/logger'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const ip = getIP(req)
  const rateLimitResult = await checkRateLimit(`session:${ip}`, {
    windowMs: 60 * 1000, // 1 minute
    maxRequests: 30,
    keyPrefix: 'ratelimit:session',
    onError: resolveRateLimitOnError('memory-fallback'),
  })
  
  const headers = getRateLimitHeaders(rateLimitResult)
  
  if (!rateLimitResult.allowed) {
    return NextResponse.json(
      { error: 'Too many requests' },
      { status: 429, headers }
    )
  }

  try {
    const auth = await getAuth(req)
    
    if (!auth) {
      return NextResponse.json(
        { authenticated: false },
        { headers }
      )
    }

    return NextResponse.json(
      {
        authenticated: true,
        user: {
          id: auth.user.id,
          email: auth.user.email,
          name: auth.user.name,
          isAdmin: auth.user.isAdmin,
        },
      },
      { headers }
    )
  } catch (error) {
    // `authenticated: false` faqat sessiya yo'qligi aniq bo'lganda qaytadi, aks holda client login sahifasiga haydaydi
    logger.error({ err: error }, 'Session check error')
    return NextResponse.json(
      { error: "Sessiyani tekshirib bo'lmadi" },
      { status: 503, headers }
    )
  }
}
