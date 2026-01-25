import { NextRequest, NextResponse } from "next/server"
import { getAuth } from "@/lib/server/auth"
import { redis } from "@/lib/server/redis"
import { Redis } from "ioredis"

const REDIS_URL = process.env.REDIS_URL
const TELEGRAM_REDIS_PREFIX = process.env.TELEGRAM_REDIS_PREFIX ?? ""
const withTelegramPrefix = (key: string) => `${TELEGRAM_REDIS_PREFIX}${key}`
const telegramChannels = {
  downloadMedia: withTelegramPrefix("telegram:download-media"),
}

let publisher: Redis | null = null

function getPublisher() {
  if (!publisher && REDIS_URL) {
    publisher = new Redis(REDIS_URL, {
      tls: REDIS_URL.includes('upstash.io') ? { rejectUnauthorized: false } : 
           REDIS_URL.startsWith('rediss://') ? { rejectUnauthorized: false } : undefined,
      maxRetriesPerRequest: 3,
    })
  }
  return publisher
}

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const url = req.nextUrl.searchParams.get("url")
  if (!url) {
    return NextResponse.json({ error: "Missing url parameter" }, { status: 400 })
  }

  if (url.startsWith("tg://")) {
    return handleMTProtoMedia(url)
  }

  const isValidUrl = url.includes("cdn-telegram.org") ||
                     url.includes("telegram.org/file")
  if (!isValidUrl) {
    return NextResponse.json({ error: "Invalid telegram file URL" }, { status: 400 })
  }

  try {
    const response = await fetch(url)
    if (!response.ok) {
      // Log error but don't expose internal details to client
      return NextResponse.json({ error: "Failed to fetch media from Telegram" }, { status: 502 })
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

    const buffer = await response.arrayBuffer()

    return new NextResponse(buffer, {
      headers: {
        "Content-Type": contentType || "application/octet-stream",
        "Cache-Control": "public, max-age=31536000, immutable",
        "Content-Length": buffer.byteLength.toString(),
      },
    })
  } catch (error) {
    // Log error but don't expose internal details to client
    return NextResponse.json({ error: "Internal server error while proxying media" }, { status: 500 })
  }
}

async function handleMTProtoMedia(url: string) {
  const match = url.match(/^tg:\/\/([^/]+)\/(.+)$/)
  if (!match) {
    return NextResponse.json({ error: "Invalid tg:// URL format" }, { status: 400 })
  }

  const [, channelAccountId, fileId] = match
  const requestId = `media-${Date.now()}-${Math.random().toString(36).slice(2)}`

  const pub = getPublisher()
  if (!pub) {
    return NextResponse.json({ error: "Redis not configured" }, { status: 500 })
  }

  await pub.publish(telegramChannels.downloadMedia, JSON.stringify({
    channelAccountId,
    fileId,
    requestId,
  }))

  const maxWait = 30000
  const pollInterval = 200
  let elapsed = 0

  while (elapsed < maxWait) {
    const response = await redis.get(withTelegramPrefix(`telegram:media-response:${requestId}`))
    if (response && typeof response === "string") {
      interface MediaResponse {
        success: boolean
        buffer?: string
        fileName?: string
        mimeType?: string
        error?: string
      }
      
      const result = JSON.parse(response) as MediaResponse
      
      await redis.del(withTelegramPrefix(`telegram:media-response:${requestId}`))
      
      if (!result.success) {
        return NextResponse.json({ error: result.error || "Download failed" }, { status: 500 })
      }

      if (!result.buffer) {
        return NextResponse.json({ error: "No buffer returned" }, { status: 500 })
      }

      const buffer = Buffer.from(result.buffer, "base64")
      
      // Determine content type from mimeType, fileId, or fileName
      let contentType = result.mimeType || "application/octet-stream"
      
      if (!result.mimeType) {
        // Try to detect from fileId prefix
        if (fileId.startsWith("photo_")) {
          contentType = "image/jpeg"
        } else if (fileId.includes("video") || fileId.includes("videonote")) {
          contentType = "video/mp4"
        } else if (fileId.includes("voice")) {
          contentType = "audio/ogg"
        } else if (fileId.includes("audio")) {
          contentType = "audio/mpeg"
        } else if (fileId.includes("sticker")) {
          contentType = "image/webp"
        } else if (fileId.includes("animation")) {
          contentType = "video/mp4"
        } else if (fileId.includes("document")) {
          // Try to detect from fileName extension
          if (result.fileName) {
            const ext = result.fileName.split('.').pop()?.toLowerCase()
            const mimeTypes: Record<string, string> = {
              'jpg': 'image/jpeg',
              'jpeg': 'image/jpeg',
              'png': 'image/png',
              'gif': 'image/gif',
              'webp': 'image/webp',
              'pdf': 'application/pdf',
              'doc': 'application/msword',
              'docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              'xls': 'application/vnd.ms-excel',
              'xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              'txt': 'text/plain',
            }
            if (ext && mimeTypes[ext]) {
              contentType = mimeTypes[ext]
            }
          }
        }
      }

      return new NextResponse(buffer, {
        headers: {
          "Content-Type": contentType,
          "Cache-Control": "public, max-age=31536000, immutable",
          "Content-Length": buffer.byteLength.toString(),
          "X-Content-Type-Options": "nosniff",
        },
      })
    }

    await new Promise(resolve => setTimeout(resolve, pollInterval))
    elapsed += pollInterval
  }

  return NextResponse.json({ error: "Media download timed out" }, { status: 504 })
}
