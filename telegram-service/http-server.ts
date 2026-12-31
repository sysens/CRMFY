import * as http from 'http'
import { createHash, timingSafeEqual } from 'crypto'
import type { Redis } from 'ioredis'
import { logger } from './utils/logger'
import { activeClients, tempClients } from './state'
import { performAuthAction } from './handlers/auth'
import { handleCall, handleCallSignal } from './handlers/call'
import { getGifs, getStickers } from './handlers/media-catalog'
import { handleStreamMedia } from './handlers/stream-media'
import { toSafeError } from './utils/error-handler'
import { getMetrics } from './utils/metrics'

interface HttpServerContext {
  subscriber: Redis | null
  publisher: Redis | null
}

/** Lists the CRM asks for and waits for. */
const jsonRoutes = new Map<string, (query: URLSearchParams) => Promise<unknown>>([
  ['/stickers', getStickers],
  ['/gifs', getGifs],
])

const MAX_BODY_BYTES = 1_000_000
const AUTH_RATE_LIMIT_WINDOW_MS = 60_000
const AUTH_RATE_LIMIT_MAX = 30
const authRateLimit = new Map<string, { count: number; windowStart: number }>()

function isRedisReady(client: Redis | null): boolean {
  if (!client) return false
  return client.status === 'ready'
}

function buildHealthPayload(subscriber: Redis | null, publisher: Redis | null) {
  const subscriberReady = isRedisReady(subscriber)
  const publisherReady = isRedisReady(publisher)
  const redisConnected = subscriberReady && publisherReady

  return {
    status: redisConnected ? 'ok' : 'degraded',
    service: 'telegram',
    redisConnected,
    redis: {
      subscriber: subscriber?.status ?? 'absent',
      publisher: publisher?.status ?? 'absent',
    },
    activeClients: activeClients.size,
    tempClients: tempClients.size,
  }
}

/** Constant-time comparison (sha256 digests are equal-length, so length is not leaked either). */
function secureCompare(provided: string, expected: string): boolean {
  const providedDigest = createHash('sha256').update(provided, 'utf8').digest()
  const expectedDigest = createHash('sha256').update(expected, 'utf8').digest()
  return timingSafeEqual(providedDigest, expectedDigest)
}

function isAuthorized(req: http.IncomingMessage): boolean {
  const apiKey = req.headers['x-telegram-service-key']
  const expected = process.env.TELEGRAM_SERVICE_API_KEY
  if (!expected) {
    logger.error('TELEGRAM_SERVICE_API_KEY not configured')
    return false
  }
  return typeof apiKey === 'string' && apiKey.length > 0 && secureCompare(apiKey, expected)
}

function getClientIp(req: http.IncomingMessage): string {
  const forwarded = req.headers['x-forwarded-for']
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0]?.trim() || 'unknown'
  }
  return req.socket.remoteAddress || 'unknown'
}

function rateLimitAuth(ip: string): boolean {
  const now = Date.now()
  const entry = authRateLimit.get(ip)
  if (!entry || now - entry.windowStart > AUTH_RATE_LIMIT_WINDOW_MS) {
    authRateLimit.set(ip, { count: 1, windowStart: now })
    return true
  }
  if (entry.count >= AUTH_RATE_LIMIT_MAX) return false
  entry.count += 1
  return true
}

/** null for a body that is not JSON; throws for one that is too large. */
async function readJson(req: http.IncomingMessage) {
  const body = await new Promise<string>((resolve, reject) => {
    let data = ''
    req.on('data', (chunk) => {
      data += chunk
      if (data.length > MAX_BODY_BYTES) {
        req.pause()
        reject(new Error('Payload too large'))
      }
    })
    req.on('end', () => resolve(data))
    req.on('error', reject)
  })
  try {
    return JSON.parse(body)
  } catch {
    return null
  }
}

export function startHttpServer({ subscriber, publisher }: HttpServerContext) {
  const server = http.createServer(async (req: http.IncomingMessage, res: http.ServerResponse) => {
    if (req.method === 'POST' && req.url === '/auth') {
      try {
        if (!isAuthorized(req)) {
          res.writeHead(401, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ success: false, error: 'Unauthorized' }))
          return
        }

        const contentType = req.headers['content-type']
        if (!contentType || !contentType.toString().includes('application/json')) {
          res.writeHead(415, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ success: false, error: 'Invalid Content-Type' }))
          return
        }

        const ip = getClientIp(req)
        if (!rateLimitAuth(ip)) {
          res.writeHead(429, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ success: false, error: 'Too many requests' }))
          return
        }

        const payload = await readJson(req)
        if (!payload || !payload.action || !payload.sessionId) {
          res.writeHead(400, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ success: false, error: 'Invalid auth payload' }))
          return
        }

        if (
          typeof payload.sessionId !== 'string' ||
          payload.sessionId.length > 128 ||
          !/^[a-zA-Z0-9_-]+$/.test(payload.sessionId)
        ) {
          res.writeHead(400, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ success: false, error: 'Invalid sessionId' }))
          return
        }

        const response = await performAuthAction(payload)
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(response))
        return
      } catch (error) {
        if (error instanceof Error && error.message === 'Payload too large') {
          // `close` ends the connection after the answer, so the rest of the body is never read.
          res.writeHead(413, { 'Content-Type': 'application/json', Connection: 'close' })
          res.end(JSON.stringify({ success: false, error: 'Payload too large' }))
          return
        }
        if (error instanceof Error && error.message.startsWith('Unknown action')) {
          res.writeHead(400, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ success: false, error: 'Unknown action' }))
          return
        }
        const safe = toSafeError(error)
        const status = safe.code === 'NETWORK_ERROR' ? 503 : 500
        res.writeHead(status, { 'Content-Type': 'application/json' })
        res.end(
          JSON.stringify({ success: false, error: safe.message, code: safe.code, waitSeconds: safe.waitSeconds })
        )
        return
      }
    }

    if (req.method === 'GET' && req.url?.startsWith('/media?')) {
      if (!isAuthorized(req)) {
        res.writeHead(401, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: 'Unauthorized' }))
        return
      }
      await handleStreamMedia(req, res, new URL(req.url, 'http://localhost').searchParams)
      return
    }

    const [pathname, search] = (req.url ?? '').split('?')
    const getJson = req.method === 'GET' ? jsonRoutes.get(pathname) : undefined
    if (getJson) {
      if (!isAuthorized(req)) {
        res.writeHead(401, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: 'Unauthorized' }))
        return
      }
      try {
        const answer = JSON.stringify(await getJson(new URLSearchParams(search)))
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(answer)
      } catch (error) {
        const { code, message } = toSafeError(error)
        res.writeHead(502, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: message, code }))
      }
      return
    }

    if (req.method === 'POST' && (pathname === '/call' || pathname === '/call/signal')) {
      if (!isAuthorized(req)) {
        res.writeHead(401, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: 'Unauthorized' }))
        return
      }
      const query = new URLSearchParams(search)
      if (pathname === '/call') {
        await handleCall(res, query)
        return
      }
      const isDelivered = handleCallSignal(query, (await readJson(req).catch(() => null)) ?? {})
      res.writeHead(isDelivered ? 200 : 404, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(isDelivered ? { success: true } : { error: "Qo'ng'iroq tugagan" }))
      return
    }

    if (req.url === '/ready') {
      const payload = buildHealthPayload(subscriber, publisher)
      res.writeHead(payload.redisConnected ? 200 : 503, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(payload))
      return
    }

    if (req.url === '/health') {
      const authorized = isAuthorized(req)

      // UptimeRobot va shunga o'xshash monitoring servislar uchun
      // minimal ochiq health javob (auth talab qilinmaydi)
      if (!authorized) {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(
          JSON.stringify({
            status: 'ok',
            service: 'telegram',
          })
        )
        return
      }

      // Ichki servislar (Next.js app va boshqalar) uchun to'liq health ma'lumot
      const payload = buildHealthPayload(subscriber, publisher)
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(payload))
    } else if (req.url === '/stats') {
      if (!isAuthorized(req)) {
        res.writeHead(401, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: 'Unauthorized' }))
        return
      }
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({
          activeClients: activeClients.size,
          tempClients: tempClients.size,
          clients: Array.from(activeClients.keys()),
          metrics: getMetrics(),
        })
      )
    } else {
      res.writeHead(404)
      res.end()
    }
  })

  const PORT = Number(process.env.PORT) || 3002
  // Default: all interfaces (docker-compose reaches the service as http://crmfy-telegram:3002).
  // Set TELEGRAM_SERVICE_HOST=127.0.0.1 for single-host (PM2) deployments to keep it private.
  const HOST = process.env.TELEGRAM_SERVICE_HOST?.trim()
  const onListening = () => {
    logger.info(`HTTP server on ${HOST ?? '*'}:${PORT}`)
    logger.info(`Health check: http://${HOST && HOST !== '0.0.0.0' && HOST !== '::' ? HOST : 'localhost'}:${PORT}/health`)
  }
  if (HOST) {
    server.listen(PORT, HOST, onListening)
  } else {
    server.listen(PORT, onListening)
  }

  return server
}
