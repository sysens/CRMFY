import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { checkApiRateLimit, getApiRateLimitId, getIP } from '@/lib/server/rate-limit'

/**
 * Proxy middleware for Next.js 16.1.1+
 */
export async function middleware(request: NextRequest) {
  return await proxy(request);
}

function getApiRateLimitConfig(pathname: string): { limit: number; windowSeconds: number } {
  if (
    pathname === '/api/dashboard/stats' ||
    pathname === '/api/me/dashboard-config' ||
    pathname.startsWith('/api/analytics') ||
    pathname.startsWith('/api/inbox')
  ) {
    return { limit: 300, windowSeconds: 60 }
  }
  return { limit: 120, windowSeconds: 60 }
}

function getApiRateLimitBucket(pathname: string): string {
  if (pathname.startsWith('/api/analytics')) return 'analytics'
  if (pathname.startsWith('/api/dashboard') || pathname.startsWith('/api/me/dashboard-config')) return 'dashboard'
  if (pathname.startsWith('/api/inbox')) return 'inbox'
  if (pathname.startsWith('/api/contacts')) return 'contacts'
  if (pathname.startsWith('/api/tasks')) return 'tasks'
  if (pathname.startsWith('/api/deals')) return 'deals'
  if (pathname.startsWith('/api/leads')) return 'leads'
  return 'default'
}

function normalizeOrigin(value: string | undefined): string | null {
  if (!value) return null

  try {
    return new URL(value).origin
  } catch {
    return null
  }
}

function getAllowedApiOrigin(request: NextRequest): string | null {
  const requestOrigin = request.headers.get('origin')
  const normalizedRequestOrigin = normalizeOrigin(requestOrigin ?? undefined)

  if (!normalizedRequestOrigin) {
    return null
  }

  const allowedOrigins = new Set<string>([
    request.nextUrl.origin,
  ])

  const configuredOrigins = (process.env.CORS_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((origin) => normalizeOrigin(origin.trim()))
    .filter((origin): origin is string => origin !== null)

  for (const origin of configuredOrigins) {
    allowedOrigins.add(origin)
  }

  if (process.env.NODE_ENV !== 'production') {
    for (const devOrigin of ['http://localhost:3000', 'http://127.0.0.1:3000', 'http://192.168.111.10:3000']) {
      allowedOrigins.add(devOrigin)
    }
  }

  return allowedOrigins.has(normalizedRequestOrigin) ? normalizedRequestOrigin : null
}

function getNormalizedOriginsFromEnv(value: string | undefined): string[] {
  if (!value) {
    return []
  }

  return value
    .split(',')
    .map((origin) => normalizeOrigin(origin.trim()))
    .filter((origin): origin is string => origin !== null)
}

function generateNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  let binary = ''

  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }

  return btoa(binary)
}

function buildCsp(nonce: string, isProduction: boolean, pusherCluster: string | undefined): string {
  const connectSources = new Set<string>([
    "'self'",
    'https://*.pusher.com',
    'wss://*.pusher.com',
    'https://*.sentry.io',
  ])

  if (pusherCluster) {
    connectSources.add(`https://sockjs-${pusherCluster}.pusher.com`)
    connectSources.add(`wss://ws-${pusherCluster}.pusher.com`)
  }

  for (const origin of getNormalizedOriginsFromEnv(process.env.CSP_CONNECT_SRC)) {
    connectSources.add(origin)
  }

  if (!isProduction) {
    for (const devSource of [
      'ws://localhost:*',
      'wss://localhost:*',
      'ws://127.0.0.1:*',
      'wss://127.0.0.1:*',
      'ws://192.168.111.10:*',
      'wss://192.168.111.10:*',
      'http://localhost:*',
      'http://127.0.0.1:*',
      'http://192.168.111.10:*',
    ]) {
      connectSources.add(devSource)
    }
  }

  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'wasm-unsafe-eval' blob: https://*.sentry.io https://static.cloudflareinsights.com${isProduction ? '' : " 'unsafe-eval'"}`,
    `style-src 'self' 'nonce-${nonce}' https://fonts.googleapis.com`,
    `style-src-elem 'self' 'nonce-${nonce}' https://fonts.googleapis.com`,
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data: https: blob:",
    "media-src 'self' data: https: blob:",
    "font-src 'self' data: https://fonts.gstatic.com",
    `connect-src ${Array.from(connectSources).join(' ')}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ')
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl
  const sessionId = request.cookies.get('sid')?.value
  const method = request.method
  const isCsrfTokenRoute = pathname === '/api/auth/csrf'
  const isProduction = process.env.NODE_ENV === 'production'
  const pusherCluster = process.env.NEXT_PUBLIC_PUSHER_CLUSTER
  const nonce = generateNonce()
  const requestHeaders = new Headers(request.headers)
  requestHeaders.set('x-nonce', nonce)

  // Handle preflight requests for API routes
  if (method === 'OPTIONS' && pathname.startsWith('/api')) {
    const allowedOrigin = getAllowedApiOrigin(request)
    if (!allowedOrigin) {
      return NextResponse.json({ error: 'Origin not allowed' }, { status: 403 })
    }

    return new NextResponse(null, {
      status: 200,
      headers: {
        'Access-Control-Allow-Origin': allowedOrigin,
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, PATCH, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-CSRF-Token, X-API-Key, X-Webform-Submit-Token',
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Max-Age': '86400',
        'Vary': 'Origin',
      },
    })
  }

  // 1. Security Headers
  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  })
  
  // Basic security headers
  response.headers.set('X-Frame-Options', 'DENY')
  response.headers.set('X-Content-Type-Options', 'nosniff')
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')
  response.headers.set('X-XSS-Protection', '1; mode=block')
  response.headers.set('Content-Security-Policy', buildCsp(nonce, isProduction, pusherCluster))
  response.headers.set('x-nonce', nonce)
  
  // CORS headers for API routes
  if (pathname.startsWith('/api')) {
    const allowedOrigin = getAllowedApiOrigin(request)
    if (allowedOrigin) {
      response.headers.set('Access-Control-Allow-Origin', allowedOrigin)
      response.headers.set('Access-Control-Allow-Credentials', 'true')
      response.headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, PATCH, OPTIONS')
      response.headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-CSRF-Token, X-API-Key, X-Webform-Submit-Token')
      response.headers.set('Vary', 'Origin')
    }
  }
  
  // 2. Rate Limiting for API — bitta umumiy kalit (api:IP), Redis GET+INCR kamayadi
  if (pathname.startsWith('/api') && !isCsrfTokenRoute) {
    const ip = getIP(request)
    const identifier = sessionId ? `sid:${sessionId}` : `ip:${ip}`
    const bucket = getApiRateLimitBucket(pathname)
    const { limit, windowSeconds } = getApiRateLimitConfig(pathname)
    const rl = await checkApiRateLimit(getApiRateLimitId(identifier, bucket), limit, windowSeconds)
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
    pathname === '/privacy-policy' ||
    pathname === '/terms-of-service' ||
    pathname.startsWith('/webforms/') ||
    pathname.startsWith('/api/integrations/tiktok/callback') ||
    pathname.startsWith('/setup-password') ||
    pathname.startsWith('/forgot-password') ||
    pathname.startsWith('/reset-password') ||
    pathname.startsWith('/api/public') ||
    pathname.startsWith('/api/auth') ||
    pathname === '/api/health' ||
    pathname === '/api/metrics/telegram' ||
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
