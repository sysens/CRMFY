import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { isAuthorizedLoadTestRequest } from '@/lib/server/load-test-auth'
import { getDevelopmentConnectSources } from '@/lib/shared/dev-origins'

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

function shouldApplyProxyApiRateLimit(isProduction: boolean): boolean {
  return isProduction || process.env.ENABLE_DEV_PROXY_RATE_LIMIT === 'true'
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

function parseOrigin(value: string | undefined): string | null {
  if (!value) return null

  try {
    return new URL(value).origin
  } catch {
    return null
  }
}

function getNormalizedOriginsFromEnv(value: string | undefined): string[] {
  if (!value) {
    return []
  }

  return value
    .split(',')
    .map((origin) => parseOrigin(origin.trim()))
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
    'https://*.utel.uz',
    'wss://*.utel.uz',
    'wss://*.utel.uz:8089',
  ])

  if (pusherCluster) {
    connectSources.add(`https://sockjs-${pusherCluster}.pusher.com`)
    connectSources.add(`wss://ws-${pusherCluster}.pusher.com`)
  }

  for (const origin of getNormalizedOriginsFromEnv(process.env.CSP_CONNECT_SRC)) {
    connectSources.add(origin)
  }

  if (!isProduction) {
    for (const devSource of getDevelopmentConnectSources()) {
      connectSources.add(devSource)
    }
  }

  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'wasm-unsafe-eval' blob: https://*.sentry.io https://static.cloudflareinsights.com${isProduction ? '' : " 'unsafe-eval'"}`,
    // Sileo/Next dev overlay kabi client-side UI kutubxonalari runtime style tag inject qiladi.
    // Sentry Session Replay ham runtime'da <style> tag inject qiladi.
    `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com`,
    `style-src-elem 'self' 'unsafe-inline' https://fonts.googleapis.com`,
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data: https: blob:",
    "media-src 'self' data: https: blob:",
    "font-src 'self' data: https://fonts.gstatic.com",
    `connect-src ${Array.from(connectSources).join(' ')}`,
    // Sentry Session Replay Web Worker'i blob: orqali ishlaydi. Safari 15.4
    // va eski versiyalar `child-src` ni ham tekshiradi, shuning uchun ikkalasi ham bor.
    "worker-src 'self' blob:",
    "frame-src 'self' blob: https://www.openstreetmap.org",
    "child-src 'self' blob: https://www.openstreetmap.org",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ')
}

function applySecurityHeaders(
  response: NextResponse,
  nonce: string,
  isProduction: boolean,
  pusherCluster: string | undefined
): NextResponse {
  response.headers.set('X-Frame-Options', 'DENY')
  response.headers.set('X-Content-Type-Options', 'nosniff')
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')
  response.headers.set('X-XSS-Protection', '1; mode=block')
  response.headers.set(
    'Permissions-Policy',
    'camera=(), microphone=(self), geolocation=(), payment=(), usb=()'
  )
  response.headers.set('Content-Security-Policy', buildCsp(nonce, isProduction, pusherCluster))
  response.headers.set('x-nonce', nonce)

  if (isProduction) {
    response.headers.set(
      'Strict-Transport-Security',
      'max-age=31536000; includeSubDomains; preload'
    )
  }

  return response
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl

  if (
    (
      pathname.startsWith('/api/load-tests/') ||
      (pathname.startsWith('/api/public/webforms/') && pathname.endsWith('/webhook'))
    ) &&
    isAuthorizedLoadTestRequest(request.headers)
  ) {
    return NextResponse.next()
  }

  const sessionId = request.cookies.get('sid')?.value
  const isCsrfTokenRoute = pathname === '/api/auth/csrf'
  const isAuthApiRoute = pathname.startsWith('/api/auth')
  const isHealthcheckRoute = pathname === '/api/health' || pathname === '/api/metrics/telegram'
  const isProduction = process.env.NODE_ENV === 'production'
  const pusherCluster = process.env.NEXT_PUBLIC_PUSHER_CLUSTER
  const nonce = generateNonce()
  const requestHeaders = new Headers(request.headers)
  requestHeaders.set('x-nonce', nonce)

  // 1. Security Headers
  const response = applySecurityHeaders(
    NextResponse.next({
      request: {
        headers: requestHeaders,
      },
    }),
    nonce,
    isProduction,
    pusherCluster
  )
  
  // 2. Rate Limiting for API — bitta umumiy kalit (api:IP), Redis GET+INCR kamayadi
  if (
    shouldApplyProxyApiRateLimit(isProduction) &&
    pathname.startsWith('/api') &&
    !isCsrfTokenRoute &&
    !isAuthApiRoute &&
    !isHealthcheckRoute &&
    !isAuthorizedLoadTestRequest(request.headers)
  ) {
    const { checkApiRateLimit, getApiRateLimitId, getIP } = await import('@/lib/server/rate-limit')
    const ip = getIP(request)
    const identifier = sessionId ? `sid:${sessionId}` : `ip:${ip}`
    const bucket = getApiRateLimitBucket(pathname)
    const { limit, windowSeconds } = getApiRateLimitConfig(pathname)
    const rl = await checkApiRateLimit(getApiRateLimitId(identifier, bucket), limit, windowSeconds)
    if (!rl.allowed) {
      return applySecurityHeaders(
        NextResponse.json(
          { error: `Too many requests. Try again in ${rl.retryAfter || 60}s` },
          {
            status: 429,
            headers: {
              'Retry-After': (rl.retryAfter || 60).toString(),
              'X-RateLimit-Limit': String(limit),
              'X-RateLimit-Remaining': rl.remaining.toString(),
              'X-RateLimit-Reset': rl.resetAt.toISOString(),
            },
          }
        ),
        nonce,
        isProduction,
        pusherCluster
      )
    }
  }

  // 3. Routing & Session Check
  // Public paths (accessible without login)
  const isPublicPath = 
    pathname === '/' || 
    pathname === '/healthz' ||
    pathname === '/login' || 
    pathname === '/register' ||
    pathname === '/privacy-policy' ||
    pathname === '/terms-of-service' ||
    pathname.startsWith('/webforms/') ||
    pathname.startsWith('/api/integrations/tiktok/callback') ||
    pathname.startsWith('/api/integrations/zernio/callback') ||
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
      return applySecurityHeaders(
        NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
        nonce,
        isProduction,
        pusherCluster
      )
    }
    return applySecurityHeaders(
      NextResponse.redirect(new URL('/login', request.url)),
      nonce,
      isProduction,
      pusherCluster
    )
  }

  return response
}

export const config = {
  // Protect everything except static files and public routes
  matcher: ['/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|.*\\..*).*)'],
}
