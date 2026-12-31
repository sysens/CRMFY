import { after, NextRequest, NextResponse } from "next/server"
import { siteFileUrl } from "@/lib/client/file-url"
import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { redis } from "@/lib/server/redis"
import {
  buildTelegramMediaCacheKey,
  cacheTelegramMediaResponse,
  TELEGRAM_MEDIA_WAIT_TIMEOUT_MS,
  waitForMediaResponse,
} from "@/lib/server/telegram-media-handler"
import { processTelegramMediaJob } from "@/lib/server/telegram-media-job"
import { getTelegramServiceUrl } from "@/lib/server/telegram/auth/client-creator"
import { logger } from "@/lib/server/logger"
import { TELEGRAM_FILE_TYPES } from "@/lib/server/inbox/attachment-url"
import { mediaPickerRateLimiter, mediaRateLimiter, getRateLimitHeaders } from "@/lib/server/rate-limit"
import { Redis } from "ioredis"
import { Provider } from "@/lib/shared/prisma-enums"

const REDIS_URL = process.env.REDIS_URL
const TELEGRAM_REDIS_PREFIX = process.env.TELEGRAM_REDIS_PREFIX ?? ""
const withTelegramPrefix = (key: string) => `${TELEGRAM_REDIS_PREFIX}${key}`
const telegramChannels = {
  downloadMedia: withTelegramPrefix("telegram:download-media"),
}

// ✅ Singleton Redis publisher with proper cleanup
let publisher: Redis | null = null
let publisherInitialized = false
let exitHandlerRegistered = false

function getPublisher() {
  if (!publisherInitialized && REDIS_URL) {
    const allowInsecureTls = process.env.REDIS_TLS_INSECURE === "true"
    publisher = new Redis(REDIS_URL, {
      tls: REDIS_URL.startsWith('rediss://')
        ? { rejectUnauthorized: !allowInsecureTls }
        : undefined,
      // Long-running publisher should keep retrying after transient Redis outages.
      maxRetriesPerRequest: null,
      retryStrategy: (times) => Math.min(times * 200, 5000),
      // Lazily connect, but allow command queueing until the connection is ready
      lazyConnect: true,
      enableOfflineQueue: true,
    })
    
    publisher.on('error', (err) => {
      logger.error({ err }, 'Redis publisher error in media route')
    })
    
    // ✅ Handle connection errors
    publisher.on('connect', () => {
      logger.debug('Redis publisher connected in media route')
    })
    
    publisher.on('close', () => {
      logger.warn('Redis publisher connection closed in media route')
    })
    
    publisherInitialized = true
    
    // ✅ Register exit handler only once
    if (!exitHandlerRegistered) {
      exitHandlerRegistered = true
      process.on('beforeExit', async () => {
        if (publisher) {
          await publisher.quit().catch(() => {})
          publisher = null
          publisherInitialized = false
        }
      })
    }
  }
  return publisher
}

// ✅ File size limits
const MAX_FILE_SIZE = 100 * 1024 * 1024 // 100MB
const FETCH_TIMEOUT = 30000 // 30 seconds

function toLogSafeUrl(input: string): string {
  try {
    const parsed = new URL(input)
    return `${parsed.origin}${parsed.pathname}`
  } catch {
    return "invalid-url"
  }
}

/** Brauzer fayl domeniga emas, saytning o'z yo'liga yuboriladi: ba'zi tarmoqlar u domenni uzadi. */
function redirectToStoredFile(fileUrl: string, headers: Record<string, string>) {
  return new NextResponse(null, { status: 307, headers: { ...headers, Location: siteFileUrl(fileUrl) } })
}

async function canAccessTelegramMedia(
  workspaceId: string,
  channelAccountId: string
): Promise<boolean> {
  const channelAccount = await prisma.channelAccount.findFirst({
    where: {
      id: channelAccountId,
      workspaceId,
      provider: Provider.telegram,
      status: { in: ["connected", "active"] },
    },
    select: { id: true },
  })

  return Boolean(channelAccount)
}

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth?.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!(await hasResourceActionForAuth(auth, "inbox", "view"))) {
    return NextResponse.json({ error: "Missing permission: inbox:view" }, { status: 403 })
  }

  const workspaceId = auth.workspace.id
  // Stiker va GIF tanlash oynasi: xabarda bo'lmagan, bittada o'nlab so'raladigan mayda fayllar
  const thumb = req.nextUrl.searchParams.get("thumb") ?? ""
  const pickerType = req.nextUrl.searchParams.get("type") ?? ""
  
  // ✅ Rate limiting
  const rateLimitResult = await (thumb || pickerType ? mediaPickerRateLimiter : mediaRateLimiter)(`workspace:${workspaceId}`)
  const rateLimitHeaders = getRateLimitHeaders(rateLimitResult)
  
  if (!rateLimitResult.allowed) {
    logger.warn({ workspaceId, retryAfter: rateLimitResult.retryAfter }, "Media rate limit exceeded")
    return NextResponse.json(
      { error: "Too many requests", retryAfter: rateLimitResult.retryAfter },
      { status: 429, headers: rateLimitHeaders }
    )
  }

  if ((thumb && !/^[a-z]$/.test(thumb)) || (pickerType && !TELEGRAM_FILE_TYPES.has(pickerType))) {
    return NextResponse.json({ error: "Invalid preview" }, { status: 400, headers: rateLimitHeaders })
  }

  const url = req.nextUrl.searchParams.get("url")
  if (!url) {
    return NextResponse.json(
      { error: "Missing url parameter" },
      { status: 400, headers: rateLimitHeaders }
    )
  }
  const range = req.headers.get('range')

  if (url.startsWith("tg://")) {
    return handleMTProtoMedia(req, url, workspaceId, rateLimitHeaders, range, { thumb, pickerType })
  }

  let parsedUrl: URL
  try {
    parsedUrl = new URL(url)
  } catch {
    return NextResponse.json(
      { error: "Invalid telegram file URL" },
      { status: 400, headers: rateLimitHeaders }
    )
  }

  const hostAllowed =
    parsedUrl.hostname === "cdn-telegram.org" ||
    (parsedUrl.hostname === "telegram.org" && parsedUrl.pathname.startsWith("/file/"))
  if (!hostAllowed) {
    return NextResponse.json(
      { error: "Invalid telegram file URL" },
      { status: 400, headers: rateLimitHeaders }
    )
  }

  try {
    const logSafeUrl = toLogSafeUrl(url)
    // ✅ Fetch with timeout
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT)
    
    const response = await fetch(url, { 
      signal: controller.signal,
      headers: {
        ...(range ? { Range: range } : {}),
      },
    }).finally(() => clearTimeout(timeoutId))
    
    if (!response.ok) {
      logger.error({ url: logSafeUrl, status: response.status }, "Failed to fetch media from Telegram")
      return NextResponse.json(
        { error: "Failed to fetch media from Telegram" },
        { status: 502, headers: rateLimitHeaders }
      )
    }

    // ✅ Check content length before downloading
    const contentLength = response.headers.get("content-length")
    if (contentLength && parseInt(contentLength) > MAX_FILE_SIZE) {
      logger.warn({ url: logSafeUrl, size: contentLength }, "Media file too large")
      return NextResponse.json(
        { error: "File too large (max 100MB)" },
        { status: 413, headers: rateLimitHeaders }
      )
    }

    let contentType = response.headers.get("content-type")
    
    if (!contentType || contentType === "application/octet-stream") {
      const ext = url.split('.').pop()?.split('?')[0].toLowerCase()
      const mimeTypes: Record<string, string> = {
        jpg: 'image/jpeg',
        jpeg: 'image/jpeg',
        png: 'image/png',
        gif: 'image/gif',
        webp: 'image/webp',
        ogg: 'audio/ogg',
        oga: 'audio/ogg',
        mp3: 'audio/mpeg',
        m4a: 'audio/mp4',
        opus: 'audio/ogg',
        mp4: 'video/mp4',
        mov: 'video/quicktime',
        webm: 'video/webm',
        avi: 'video/x-msvideo',
      }
      
      if (ext && mimeTypes[ext]) {
        contentType = mimeTypes[ext]
      } else if (url.includes('/voice/')) {
        contentType = 'audio/ogg'
      } else if (url.includes('/video/') || url.includes('/video_note/')) {
        contentType = 'video/mp4'
      } else {
        contentType = 'image/jpeg'
      }
    }

    if (range) {
      const contentRange = response.headers.get("content-range")
      if (!response.body) {
        return NextResponse.json(
          { error: "Failed to fetch media from Telegram" },
          { status: 502, headers: rateLimitHeaders }
        )
      }
      return new NextResponse(response.body, {
        status: response.status,
        headers: {
          "Content-Type": contentType || "application/octet-stream",
          "Cache-Control": "public, max-age=31536000, immutable",
          "Accept-Ranges": "bytes",
          ...(contentRange ? { "Content-Range": contentRange } : {}),
          ...(contentLength ? { "Content-Length": contentLength } : {}),
          ...rateLimitHeaders,
        },
      })
    }

    const buffer = await response.arrayBuffer()
    
    // ✅ Validate actual size after download
    if (buffer.byteLength > MAX_FILE_SIZE) {
      logger.warn({ url: logSafeUrl, size: buffer.byteLength }, "Downloaded media file too large")
      return NextResponse.json(
        { error: "File too large (max 100MB)" },
        { status: 413, headers: rateLimitHeaders }
      )
    }

    logger.debug({ url: logSafeUrl, size: buffer.byteLength, contentType }, "Media fetched successfully")

    return new NextResponse(buffer, {
      headers: {
        "Content-Type": contentType || "application/octet-stream",
        "Cache-Control": "public, max-age=31536000, immutable",
        "Content-Length": buffer.byteLength.toString(),
        ...rateLimitHeaders,
      },
    })
  } catch (error) {
    const logSafeUrl = toLogSafeUrl(url)
    if (error instanceof Error && error.name === 'AbortError') {
      logger.error({ url: logSafeUrl }, "Media fetch timeout")
      return NextResponse.json(
        { error: "Request timeout" },
        { status: 504, headers: rateLimitHeaders }
      )
    }
    
    logger.error({ err: error, url: logSafeUrl }, "Internal server error while proxying media")
    return NextResponse.json(
      { error: "Internal server error while proxying media" },
      { status: 500, headers: rateLimitHeaders }
    )
  }
}

/**
 * Passes a file from Telegram to the browser while it is still being downloaded. Returns null when
 * the service gives nothing: the file is then fetched into the storage first, as a whole.
 */
async function streamFromTelegram(
  req: NextRequest,
  media: { channelAccountId: string; fileId: string; mediaType: string; thumb?: string },
  rateLimitHeaders: Record<string, string>
): Promise<NextResponse | null> {
  const range = req.headers.get("range")
  // Only the start is limited: a long video may take as long as it is watched.
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT)

  try {
    const response = await fetch(`${getTelegramServiceUrl()}/media?${new URLSearchParams(media as Record<string, string>)}`, {
      signal: AbortSignal.any([req.signal, controller.signal]),
      cache: "no-store",
      headers: {
        "X-Telegram-Service-Key": process.env.TELEGRAM_SERVICE_API_KEY ?? "",
        ...(range ? { Range: range } : {}),
      },
    })
    if (response.status === 410) {
      return NextResponse.json(await response.json(), { status: 410, headers: rateLimitHeaders })
    }
    if (!response.ok || !response.body) {
      logger.warn({ status: response.status, channelAccountId: media.channelAccountId }, "Telegram media stream refused")
      return null
    }

    const headers = new Headers({
      ...rateLimitHeaders,
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    })
    for (const name of ["content-type", "content-length", "content-range", "accept-ranges"]) {
      const value = response.headers.get(name)
      if (value) headers.set(name, value)
    }
    return new NextResponse(response.body, { status: response.status, headers })
  } catch (error) {
    logger.warn({ err: error, channelAccountId: media.channelAccountId }, "Telegram media stream failed")
    return null
  } finally {
    clearTimeout(timeoutId)
  }
}

async function handleMTProtoMedia(
  req: NextRequest,
  url: string,
  workspaceId: string,
  rateLimitHeaders: Record<string, string>,
  range: string | null,
  { thumb, pickerType }: { thumb: string; pickerType: string }
) {
  const match = url.match(/^tg:\/\/([^/]+)\/(.+)$/)
  if (!match) {
    return NextResponse.json(
      { error: "Invalid tg:// URL format" },
      { status: 400, headers: rateLimitHeaders }
    )
  }

  const [, channelAccountId, fileId] = match

  const allowed = await canAccessTelegramMedia(workspaceId, channelAccountId)
  if (!allowed) {
    return NextResponse.json(
      { error: "Forbidden" },
      { status: 403, headers: rateLimitHeaders }
    )
  }

  if (thumb || pickerType) {
    return (
      (await streamFromTelegram(req, { channelAccountId, fileId, mediaType: pickerType, thumb }, rateLimitHeaders)) ??
      NextResponse.json({ error: "Failed to fetch media from Telegram" }, { status: 502, headers: rateLimitHeaders })
    )
  }

  const cacheKey = buildTelegramMediaCacheKey(channelAccountId, fileId)

  const cachedUrl = (await redis.get(cacheKey)) as string | null | undefined
  if (typeof cachedUrl === "string" && cachedUrl.length > 0) {
    if (range) {
      const response = await fetch(cachedUrl, { headers: { Range: range } })
      if (!response.ok || !response.body) {
        return NextResponse.json(
          { error: "Failed to fetch media from storage" },
          { status: 502, headers: rateLimitHeaders }
        )
      }
      const contentType = response.headers.get("content-type") || "application/octet-stream"
      const contentRange = response.headers.get("content-range")
      const contentLength = response.headers.get("content-length")
      return new NextResponse(response.body, {
        status: response.status,
        headers: {
          "Content-Type": contentType,
          "Cache-Control": "public, max-age=31536000, immutable",
          "Accept-Ranges": "bytes",
          ...(contentRange ? { "Content-Range": contentRange } : {}),
          ...(contentLength ? { "Content-Length": contentLength } : {}),
          ...rateLimitHeaders,
        },
      })
    }
    logger.debug({ cacheKey }, "Media cache hit, redirecting to R2")
    return redirectToStoredFile(cachedUrl, rateLimitHeaders)
  }

  // The original file name is not stored, but the type is enough for the browser to play or open the file.
  const message = await prisma.message.findFirst({
    where: { workspaceId, mediaUrl: url },
    select: { id: true, conversationId: true, mediaType: true },
  })
  const mediaType = message?.mediaType ?? ""

  const stream = await streamFromTelegram(req, { channelAccountId, fileId, mediaType }, rateLimitHeaders)
  if (stream) {
    // Telegram's own link to the file expires, so the first view also makes sure that a copy is kept.
    if (stream.ok && message && (!range || range.startsWith("bytes=0-"))) {
      after(() =>
        processTelegramMediaJob({
          channelAccountId,
          workspaceId,
          conversationId: message.conversationId,
          messageId: message.id,
          fileId,
          fileName: "",
          mediaType,
        }).catch((err) => logger.warn({ err, messageId: message.id }, "Failed to store streamed Telegram media"))
      )
    }
    return stream
  }

  const requestId = `media-${Date.now()}-${Math.random().toString(36).slice(2)}`

  const pub = getPublisher()
  if (!pub) {
    return NextResponse.json(
      { error: "Redis not configured" },
      { status: 500, headers: rateLimitHeaders }
    )
  }

  const receivers = await pub.publish(telegramChannels.downloadMedia, JSON.stringify({
    channelAccountId,
    fileId,
    requestId,
    workspaceId,
    mediaType: mediaType || undefined,
  }))
  if (receivers === 0) {
    logger.error({ requestId, channelAccountId }, "Media download request reached no telegram-service")
    return NextResponse.json(
      { error: "Telegram servisi ishlamayapti. Birozdan keyin qayta urinib ko'ring." },
      { status: 503, headers: rateLimitHeaders }
    )
  }

  // ✅ Event-driven waiting (no polling) – media download + R2 upload can be slow on Telegram DCs.
  try {
    const result = await waitForMediaResponse(requestId, TELEGRAM_MEDIA_WAIT_TIMEOUT_MS)
    
    if (!result.success) {
      const isExpired = result.code === "FILE_REFERENCE_EXPIRED"
      logger[isExpired ? "warn" : "error"]({ requestId, error: result.error, code: result.code }, "Media download failed")
      return NextResponse.json(
        {
          error: result.error || "Download failed",
          code: result.code ?? undefined,
        },
        { status: isExpired ? 410 : 500, headers: rateLimitHeaders }
      )
    }
    // ✅ Return R2 URL - redirect to it va cache'ga yozish (keyingi so'rovlar tez)
    if (result.url) {
      await cacheTelegramMediaResponse(channelAccountId, fileId, result).catch((err) => {
        logger.warn({ err, cacheKey }, "Failed to cache media R2 URL")
      })
      // DB dagi eski tg:// mediaUrl ni ham R2 URL ga yangilab qo'yamiz (worker'siz ham ishlashi uchun)
      try {
        const dbMediaUrl = `tg://${channelAccountId}/${fileId}`
        await prisma.message.updateMany({
          where: {
            workspaceId,
            mediaUrl: dbMediaUrl,
          },
          data: {
            mediaUrl: result.url,
          },
        })
      } catch (err) {
        logger.warn({ err, cacheKey, workspaceId }, "Failed to update message mediaUrl to R2 URL")
      }
      if (range) {
        const response = await fetch(result.url, {
          headers: { Range: range },
        })

        if (!response.ok || !response.body) {
          logger.error({ requestId, url: result.url, status: response.status }, "Failed to fetch R2 media with range")
          return NextResponse.json(
            { error: "Failed to fetch media from storage" },
            { status: 502, headers: rateLimitHeaders }
          )
        }

        const contentType = response.headers.get("content-type") || "application/octet-stream"
        const contentRange = response.headers.get("content-range")
        const contentLength = response.headers.get("content-length")

        return new NextResponse(response.body, {
          status: response.status,
          headers: {
            "Content-Type": contentType,
            "Cache-Control": "public, max-age=31536000, immutable",
            "Accept-Ranges": "bytes",
            ...(contentRange ? { "Content-Range": contentRange } : {}),
            ...(contentLength ? { "Content-Length": contentLength } : {}),
            ...rateLimitHeaders,
          },
        })
      }

      logger.debug({ requestId, url: result.url }, "Media download successful, redirecting to R2")
      return redirectToStoredFile(result.url, rateLimitHeaders)
    } else {
      logger.error({ requestId }, "No media URL returned from service")
      return NextResponse.json({ error: "No media URL returned from service" }, { status: 500, headers: rateLimitHeaders })
    }
  } catch (error) {
    logger.error({ err: error, requestId }, "Media download exception")
    return NextResponse.json(
      { error: "Fayl Telegramdan yuklanmadi. Birozdan keyin qayta urinib ko'ring." },
      { status: 504, headers: rateLimitHeaders }
    )
  }
}
