import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { checkApiRateLimit, getApiRateLimitId } from '@/lib/server/rate-limit'

/**
 * Proxy middleware for Next.js 16.1.1+
 */
export async function middleware(request: NextRequest) {
  return await proxy(request);
}

function getClientIp(request: NextRequest): string {
  return request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip') ||
    'unknown'
}

function getApiRateLimitConfig(pathname: string): { limit: number; windowSeconds: number } {
  if (pathname === '/api/dashboard/stats' || pathname === '/api/me/dashboard-config') {
    return { limit: 300, windowSeconds: 60 }
  }
  return { limit: 120, windowSeconds: 60 }
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl
  const sessionId = request.cookies.get('sid')?.value
  const method = request.method

  // Handle preflight requests for API routes
  if (method === 'OPTIONS' && pathname.startsWith('/api')) {
    return new NextResponse(null, {
      status: 200,
      headers: {
        'Access-Control-Allow-Origin': request.headers.get('origin') || '*',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, PATCH, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-CSRF-Token',
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Max-Age': '86400',
      },
    })
  }

  // 1. Security Headers
  const response = NextResponse.next()
  
  // Basic security headers
  response.headers.set('X-Frame-Options', 'DENY')
  response.headers.set('X-Content-Type-Options', 'nosniff')
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')
  response.headers.set('X-XSS-Protection', '1; mode=block')
  
  // CORS headers for API routes
  if (pathname.startsWith('/api')) {
    const origin = request.headers.get('origin')
    if (origin) {
      response.headers.set('Access-Control-Allow-Origin', origin)
      response.headers.set('Access-Control-Allow-Credentials', 'true')
      response.headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, PATCH, OPTIONS')
      response.headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-CSRF-Token')
    }
  }
  
  // Strict CSP (Can be adjusted based on needs)
  // response.headers.set('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:;")

  // 2. Rate Limiting for API — bitta umumiy kalit (api:IP), Redis GET+INCR kamayadi
  if (pathname.startsWith('/api')) {
    const ip = getClientIp(request)
    const identifier = sessionId ? `sid:${sessionId}` : `ip:${ip}`
    const { limit, windowSeconds } = getApiRateLimitConfig(pathname)
    const rl = await checkApiRateLimit(getApiRateLimitId(identifier), limit, windowSeconds)
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rl.retryAfter || 60}s` },
        { 
          status: 429,
          headers: {
            'Retry-After': (rl.retryAfter || 60).toString(),
            'X-RateLimit-Limit': String(limit),
            'X-RateLimit-Remaining': rl.remaining.toString(),
            'X-RateLimit-Reset': rl.resetAt.toISOString(),
          }
        }
      )
    }
  }

  // 3. Routing & Session Check
  // Public paths (accessible without login)
  const isPublicPath = 
    pathname === '/' || 
    pathname === '/login' || 
    pathname === '/register' ||
    pathname === '/docs' ||
    pathname === '/privacy-policy' ||
    pathname === '/terms-of-service' ||
    pathname.startsWith('/webforms/') ||
    pathname === '/api/docs' ||
    pathname.startsWith('/api/integrations/tiktok/callback') ||
    pathname.startsWith('/setup-password') ||
    pathname.startsWith('/forgot-password') ||
    pathname.startsWith('/reset-password') ||
    pathname.startsWith('/api/public') ||
    pathname.startsWith('/api/auth') ||
    pathname === '/api/health' ||
    pathname.startsWith('/monitoring')

  const isPublicAsset =
    pathname === '/favicon.ico' ||
    pathname === '/robots.txt' ||
    pathname === '/sitemap.xml' ||
    pathname.startsWith('/_next/') ||
    /\.[^/]+$/.test(pathname)

  // If not a public path and no session cookie, redirect to login
  if (!(isPublicPath || isPublicAsset) && !sessionId) {
    if (pathname.startsWith('/api')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    const loginResponse = NextResponse.redirect(new URL('/login', request.url))
    // Copy security headers
    response.headers.forEach((value, key) => {
      loginResponse.headers.set(key, value)
    })
    return loginResponse
  }

  return response
}

export const config = {
  // Protect everything except static files and public routes
  matcher: ['/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|.*\\..*).*)'],
}
