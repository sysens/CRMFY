import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { isAuthorizedLoadTestRequest } from '@/lib/server/load-test-auth'
import { getDevelopmentConnectSources } from '@/lib/shared/dev-origins'

function getApiRateLimitConfig(pathname: string): { limit: number; windowSeconds: number } {
  if (
    pathname === '/api/dashboard/stats' ||
    pathname === '/api/me/dashboard-config' ||
    pathname.startsWith('/api/analytics') ||
    pathname.startsWith('/api/inbox') ||
    pathname.startsWith('/api/media')
  ) {
    return { limit: 300, windowSeconds: 60 }
  }
  return { limit: 120, windowSeconds: 60 }
}

// Sessiya ID formati (lib/server/auth: crypto.randomBytes(32).toString("hex")).
const SESSION_ID_FORMAT = /^[a-f0-9]{64}$/i

function readPositiveIntEnv(name: string, fallback: number): number {
  const parsed = Number.parseInt(process.env[name]?.trim() ?? '', 10)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback
}

/**
 * sid bo'yicha bucket faqat format jihatdan to'g'ri sessiya ID uchun ishlatiladi.
 * Aks holda (yo'q yoki soxta sid) — IP bo'yicha, shunda tasodifiy sid bilan har safar
 * yangi bucket olib bo'lmaydi.
 */
function getProxyApiRateLimitIdentity(sessionId: string | undefined, ip: string): {
  identifier: string
  sessionScoped: boolean
} {
  if (sessionId && SESSION_ID_FORMAT.test(sessionId)) {
    return { identifier: `sid:${sessionId}`, sessionScoped: true }
  }
  return { identifier: `ip:${ip}`, sessionScoped: false }
}

/**
 * Tashqi xizmatlar (cron, customer portal, OAuth redirect) uchun API yo'llari: ular sid
 * cookie yubormaydi va o'zlarini o'zlari autentifikatsiya qiladi:
 * - /api/cron/*                         → verifyCronAuth (CRON_SECRET, Bearer / X-Cron-Secret)
 * - /api/customer-portal/access-requests, /profile → isCustomerPortalAuthorized (CRMFY_PORTAL_SECRET)
 * - /api/integrations/{facebook,instagram}/callback → faqat code/state ni fragment orqali
 *   /settings ga uzatadi (almashinuv autentifikatsiyalangan client so'rovida bo'ladi)
 * - /api/integrations/tiktok/callback   → HMAC-imzolangan state
 * - /api/integrations/zernio/callback   → bir martalik connect token
 * /api/customer-portal/admin/* bu ro'yxatga kirmaydi (withAuth, sid talab qilinadi).
 */
function isSelfAuthenticatedApiPath(pathname: string): boolean {
  return (
    pathname === '/api/cron' ||
    pathname.startsWith('/api/cron/') ||
    pathname === '/api/customer-portal/access-requests' ||
    pathname === '/api/customer-portal/profile' ||
    pathname === '/api/integrations/facebook/callback' ||
    pathname === '/api/integrations/instagram/callback' ||
    pathname.startsWith('/api/integrations/tiktok/callback') ||
    pathname.startsWith('/api/integrations/zernio/callback')
  )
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
  // Rasmi ko'p sahifa yoki realtime ulanishlari boshqa API limitini yeb qo'ymasin
  if (pathname.startsWith('/api/media')) return 'media'
  if (pathname.startsWith('/api/pusher')) return 'pusher'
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

// Ommaviy veb-formalardagi Turnstile vidjeti shu manzildagi skript va iframe orqali ishlaydi.
const TURNSTILE_ORIGIN = 'https://challenges.cloudflare.com'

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
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'wasm-unsafe-eval' blob: https://*.sentry.io https://static.cloudflareinsights.com ${TURNSTILE_ORIGIN}${isProduction ? '' : " 'unsafe-eval'"}`,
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
    `frame-src 'self' blob: https://www.openstreetmap.org ${TURNSTILE_ORIGIN}`,
    `child-src 'self' blob: https://www.openstreetmap.org ${TURNSTILE_ORIGIN}`,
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
    'camera=(), microphone=(self), geolocation=(self), payment=(), usb=()'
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
  // Dashboard layout sessiya tugaganda shu manzilni login sahifasiga uzatadi
  const returnUrl = `${pathname}${request.nextUrl.search}`
  requestHeaders.set('x-return-url', returnUrl)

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
    const { identifier, sessionScoped } = getProxyApiRateLimitIdentity(sessionId, ip)
    const bucket = getApiRateLimitBucket(pathname)
    const { limit, windowSeconds } = getApiRateLimitConfig(pathname)
    let rl = await checkApiRateLimit(getApiRateLimitId(identifier, bucket), limit, windowSeconds)
    let effectiveLimit = limit

    // sid bo'yicha bucket'ga qo'shimcha: bitta IP uchun umumiy (yirikroq) limit — format
    // jihatdan to'g'ri, lekin soxta sid'larni aylantirib limitni chetlab o'tishning oldini oladi.
    if (rl.allowed && sessionScoped) {
      const ipLimit = readPositiveIntEnv('PROXY_API_IP_RATE_LIMIT', 1200)
      const ipRl = await checkApiRateLimit(getApiRateLimitId(`ip:${ip}`, 'ip-total'), ipLimit, 60)
      if (!ipRl.allowed) {
        rl = ipRl
        effectiveLimit = ipLimit
      }
    }

    if (!rl.allowed) {
      return applySecurityHeaders(
        NextResponse.json(
          { error: `Juda ko'p so'rov yuborildi. ${rl.retryAfter || 60} soniyadan keyin qayta urinib ko'ring.` },
          {
            status: 429,
            headers: {
              'Retry-After': (rl.retryAfter || 60).toString(),
              'X-RateLimit-Limit': String(effectiveLimit),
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
    isSelfAuthenticatedApiPath(pathname) ||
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
        NextResponse.json({ error: 'Autentifikatsiya talab qilinadi' }, { status: 401 }),
        nonce,
        isProduction,
        pusherCluster
      )
    }
    return applySecurityHeaders(
      NextResponse.redirect(new URL(`/login?returnUrl=${encodeURIComponent(returnUrl)}`, request.url)),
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
