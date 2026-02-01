import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { checkApiRateLimit } from '@/lib/server/rate-limit'

/**
 * Proxy middleware for Next.js 16.1.1+
 */
export async function middleware(request: NextRequest) {
  return await proxy(request);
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

  // 2. Rate Limiting for API
  if (pathname.startsWith('/api')) {
    // Determine rate limit type
    let type: 'api' | 'search' | 'login' | 'webhook' = 'api'
    if (pathname.startsWith('/api/search')) type = 'search'
    if (pathname.startsWith('/api/auth/login')) type = 'login'
    if (pathname.startsWith('/api/public')) type = 'webhook'

    const ip = request.headers.get('x-forwarded-for')?.split(',')[0] || 
               request.headers.get('x-real-ip') || 
               'unknown'
    const rl = await checkApiRateLimit(`${type}:${ip}`)
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rl.retryAfter || 60}s` },
        { 
          status: 429,
          headers: {
            'Retry-After': (rl.retryAfter || 60).toString(),
            'X-RateLimit-Limit': '100',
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
    pathname.startsWith('/setup-password') ||
    pathname.startsWith('/forgot-password') ||
    pathname.startsWith('/api/public') ||
    pathname.startsWith('/api/auth') ||
    pathname.startsWith('/api/inngest') || // Inngest webhook endpoint
    pathname === '/api/health' ||
    pathname.startsWith('/monitoring')

  // Login sahifasida sessionId bor bo'lsa ham redirect qilmaymiz – sessiya Redis'da
  // tugagan bo'lishi mumkin (cookie eski qolgan). Layout/getSession tekshiradi.
  // Bu yerdan /login → /dashboard qilsak, layout sessiya yo'q deb /login ga qaytaradi
  // va ERR_TOO_MANY_REDIRECTS loop bo'ladi. Login sahifasi /api/auth/session orqali
  // tekshiradi va haqiqiy sessiya bo'lsa client-side dashboard ga yo'naltiradi.

  // If not a public path and no session cookie, redirect to login
  if (!isPublicPath && !sessionId) {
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
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
}
