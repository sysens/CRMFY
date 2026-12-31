import { NextRequest, NextResponse } from "next/server"
import { siteFileUrl } from "@/lib/client/file-url"
import { getAuth } from "@/lib/server/auth"
import dns from "dns"
import { promisify } from "util"
import { logger } from "@/lib/server/logger"
import { normalizePublicFileUrl } from "@/lib/server/storage"

const dnsLookup = promisify(dns.lookup)

const PRIVATE_IP_RANGES = [
  /^127\./,
  /^10\./,
  /^172\.(1[6-9]|2[0-9]|3[0-1])\./,
  /^192\.168\./,
  /^169\.254\./,
  /^0\./,
  /^100\.(6[4-9]|[7-9][0-9]|1[0-1][0-9]|12[0-7])\./,
  /^198\.1[89]\./,
  /^localhost$/i,
  /^\[?::1\]?$/,
  /^\[?fe80:/i,
  /^\[?fc00:/i,
  /^\[?fd00:/i,
  /^\[?10\./i,
  /^\[?172\.(1[6-9]|2[0-9]|3[0-1])\./i,
  /^\[?192\.168\./i,
]

const ALLOWED_HOSTS = [
  'cdn1.cdn-telegram.org',
  'cdn4.cdn-telegram.org', 
  'cdn5.cdn-telegram.org',
  'pps.whatsapp.net',
]

const ALLOWED_HOST_PATTERNS = [
  /^[a-z0-9-]+\.r2\.dev$/,
  /^pub-[a-z0-9]+\.r2\.dev$/,
  /^cdn\d*\.cdn-telegram\.org$/,
  // Meta (Facebook Messenger / Instagram) avatar va media CDN — referrer blokidan qochish uchun proxy
  /\.fbcdn\.net$/i,
  /\.cdninstagram\.com$/i,
  /\.instagram\.com$/i,
  /\.fbsbx\.com$/i,
  /\.facebook\.com$/i,
]

const ALLOWED_CONTENT_TYPES = [
  'image/',
  'audio/',
  'video/',
  'application/pdf',
]

const MAX_FILE_SIZE = 50 * 1024 * 1024
const MAX_REDIRECTS = 3
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])

function toLogSafeUrl(input: string): string {
  try {
    const parsed = new URL(input)
    return `${parsed.origin}${parsed.pathname}`
  } catch {
    return "[invalid-url]"
  }
}

function isExpectedRemoteMediaMiss(input: string, status: number): boolean {
  try {
    const parsed = new URL(input)
    return parsed.hostname === "pps.whatsapp.net" && (status === 401 || status === 403 || status === 404)
  } catch {
    return false
  }
}

function isPrivateIP(ip: string): boolean {
  return PRIVATE_IP_RANGES.some(pattern => pattern.test(ip))
}

function isAllowedHost(hostname: string): boolean {
  if (ALLOWED_HOSTS.includes(hostname)) {
    return true
  }

  // R2_PUBLIC_DOMAIN bo'lmasa, r2.dev manzili o'zimizniki ekanini bilib bo'lmaydi
  if (isR2PublicHost(hostname) && !process.env.R2_PUBLIC_DOMAIN) {
    return false
  }

  return ALLOWED_HOST_PATTERNS.some(pattern => pattern.test(hostname))
}

function isR2PublicHost(hostname: string): boolean {
  return hostname.endsWith(".r2.dev")
}

function r2RedirectUrl(input: string): string | null {
  try {
    const parsed = new URL(input)
    if (!isR2PublicHost(parsed.hostname)) return null
    return normalizePublicFileUrl(parsed.toString()) ?? parsed.toString()
  } catch {
    return null
  }
}

function isAllowedContentType(contentType: string): boolean {
  return ALLOWED_CONTENT_TYPES.some(allowed => contentType.startsWith(allowed))
}

async function checkDNSRebinding(hostname: string): Promise<{ safe: boolean; resolvedIP?: string }> {
  try {
    const { address } = await dnsLookup(hostname)
    
    if (isPrivateIP(address)) {
      logger.warn({ hostname, address }, "[Media Proxy] DNS rebinding attempt detected")
      return { safe: false, resolvedIP: address }
    }
    
    return { safe: true, resolvedIP: address }
  } catch (error) {
    logger.error({ err: error, hostname }, "[Media Proxy] DNS lookup failed")
    return { safe: false }
  }
}

async function isAllowedUrl(url: string): Promise<{ allowed: boolean; reason?: string }> {
  try {
    const parsed = new URL(url)
    
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return { allowed: false, reason: 'invalid_protocol' }
    }
    
    if (isPrivateIP(parsed.hostname)) {
      return { allowed: false, reason: 'private_ip' }
    }
    
    if (!isAllowedHost(parsed.hostname)) {
        return { allowed: false, reason: 'host_not_allowed' }
      }
      
      const dnsCheck = await checkDNSRebinding(parsed.hostname)
    if (!dnsCheck.safe) {
      return { allowed: false, reason: 'dns_rebinding' }
    }
    
    return { allowed: true }
  } catch {
    return { allowed: false, reason: 'invalid_url' }
  }
}

/**
 * Redirect'larni avtomatik kuzatmaymiz: har bir hop (ko'pi bilan MAX_REDIRECTS)
 * allowlist + DNS-rebinding tekshiruvidan qayta o'tadi. Aks holda ruxsat etilgan
 * hostdan ichki tarmoqqa redirect orqali SSRF qilish mumkin edi.
 */
async function fetchWithValidatedRedirects(
  initialUrl: string,
  init: { signal: AbortSignal; headers: Record<string, string> }
): Promise<{ response: Response; finalUrl: string } | { blocked: string }> {
  let currentUrl = initialUrl

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const response = await fetch(currentUrl, { ...init, redirect: "manual" })
    if (!REDIRECT_STATUSES.has(response.status)) {
      return { response, finalUrl: currentUrl }
    }

    const location = response.headers.get("location")
    // Redirect javobining tanasini o'qimaymiz — ulanishni bo'shatamiz.
    await response.body?.cancel().catch(() => undefined)
    if (!location) {
      return { blocked: "redirect_without_location" }
    }

    let nextUrl: string
    try {
      nextUrl = new URL(location, currentUrl).toString()
    } catch {
      return { blocked: "invalid_redirect_url" }
    }

    const check = await isAllowedUrl(nextUrl)
    if (!check.allowed) {
      return { blocked: `redirect_${check.reason ?? "blocked"}` }
    }
    currentUrl = nextUrl
  }

  return { blocked: "too_many_redirects" }
}

/** Javobni buferlamasdan oqim (stream) sifatida uzatadi, hajm chegarasini kuzatadi. */
function limitStreamSize(body: ReadableStream<Uint8Array>, maxBytes: number, logUrl: string) {
  let totalSize = 0
  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        totalSize += chunk.byteLength
        if (totalSize > maxBytes) {
          logger.warn({ url: logUrl, totalSize }, "[Media Proxy] File size exceeded limit during streaming")
          controller.error(new Error("File too large"))
          return
        }
        controller.enqueue(chunk)
      },
    })
  )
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
  const range = req.headers.get('range')

  const urlCheck = await isAllowedUrl(url)
  if (!urlCheck.allowed) {
    logger.warn({ userId: auth.user.id, url: toLogSafeUrl(url), reason: urlCheck.reason }, "[Media Proxy] Blocked request")
    return NextResponse.json({ error: "Invalid or blocked media URL" }, { status: 400 })
  }

  const directR2Url = r2RedirectUrl(url)
  if (directR2Url) {
    const response = new NextResponse(null, { status: 307, headers: { Location: siteFileUrl(directR2Url) } })
    response.headers.set("Cache-Control", "public, max-age=31536000, immutable")
    response.headers.set("X-Content-Type-Options", "nosniff")
    return response
  }

  try {
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 30000)
    
    const fetched = await fetchWithValidatedRedirects(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'CRM-Media-Proxy/1.0',
        ...(range ? { Range: range } : {}),
      },
    })

    clearTimeout(timeoutId)

    if ("blocked" in fetched) {
      logger.warn({ userId: auth.user.id, url: toLogSafeUrl(url), reason: fetched.blocked }, "[Media Proxy] Blocked redirect")
      return NextResponse.json({ error: "Invalid or blocked media URL" }, { status: 400 })
    }

    const { response } = fetched

    if (!response.ok) {
      const logData = { url: toLogSafeUrl(url), status: response.status, statusText: response.statusText }
      if (isExpectedRemoteMediaMiss(url, response.status)) {
        logger.debug(logData, "Remote media URL expired or forbidden")
      } else if (response.status >= 400 && response.status < 500) {
        logger.warn(logData, "Media fetch failed")
      } else {
        logger.error(logData, "Media fetch failed")
      }
      return NextResponse.json({ error: "Failed to fetch media" }, { status: 502 })
    }

    const contentLength = response.headers.get('content-length')
    if (contentLength && parseInt(contentLength) > MAX_FILE_SIZE) {
      return NextResponse.json({ error: "File too large" }, { status: 413 })
    }

    let contentType = response.headers.get("content-type") || ""
    
    if (contentType && contentType !== "application/octet-stream" && !isAllowedContentType(contentType)) {
      logger.warn({ url: toLogSafeUrl(url), contentType }, "[Media Proxy] Blocked content-type")
      return NextResponse.json({ error: "Invalid content type" }, { status: 415 })
    }
    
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
        pdf: 'application/pdf',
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
      const contentRange = response.headers.get('content-range')
      if (!response.body) {
        return NextResponse.json({ error: "Empty response" }, { status: 502 })
      }
      return new NextResponse(response.body, {
        status: response.status,
        headers: {
          "Content-Type": contentType || "application/octet-stream",
          "Cache-Control": "public, max-age=31536000, immutable",
          "Accept-Ranges": "bytes",
          ...(contentRange ? { "Content-Range": contentRange } : {}),
          ...(contentLength ? { "Content-Length": contentLength } : {}),
          "X-Content-Type-Options": "nosniff",
        },
      })
    }

    if (!response.body) {
      return NextResponse.json({ error: "Empty response" }, { status: 502 })
    }

    // 50MB gacha faylni xotiraga buferlamasdan oqim sifatida uzatamiz.
    return new NextResponse(limitStreamSize(response.body, MAX_FILE_SIZE, toLogSafeUrl(url)), {
      headers: {
        "Content-Type": contentType || "application/octet-stream",
        "Cache-Control": "public, max-age=31536000, immutable",
        ...(contentLength ? { "Content-Length": contentLength } : {}),
        "Accept-Ranges": "bytes",
        "X-Content-Type-Options": "nosniff",
      },
    })
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      logger.error({ url: toLogSafeUrl(url) }, "[Media Proxy] Request timeout")
      return NextResponse.json({ error: "Request timeout" }, { status: 504 })
    }
    logger.error({ err: error }, "[Media Proxy] Error")
    return NextResponse.json({ error: "Internal server error while proxying media" }, { status: 500 })
  }
}
