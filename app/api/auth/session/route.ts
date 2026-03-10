import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/server/auth'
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
    onError: resolveRateLimitOnError('deny'),
  })
  
  const headers = getRateLimitHeaders(rateLimitResult)
  
  if (!rateLimitResult.allowed) {
    return NextResponse.json(
      { error: 'Too many requests' },
      { status: 429, headers }
    )
  }

  try {
    const user = await getSession()
    
    if (!user) {
      return NextResponse.json(
        { authenticated: false },
        { headers }
      )
    }

    return NextResponse.json(
      {
        authenticated: true,
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          isAdmin: user.isAdmin,
        },
      },
      { headers }
    )
  } catch (error) {
    logger.error({ err: error }, 'Session check error')
    return NextResponse.json(
      { authenticated: false },
      { headers }
    )
  }
}
