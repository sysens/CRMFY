import { NextRequest, NextResponse } from "next/server"
import { getAuth } from "@/lib/server/auth"

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const url = req.nextUrl.searchParams.get("url")
  if (!url) {
    return NextResponse.json({ error: "Missing url parameter" }, { status: 400 })
  }

  const isValidUrl = url.startsWith("https://api.telegram.org/file/bot") || 
                     url.includes("cdn-telegram.org") ||
                     url.includes("telegram.org")
  if (!isValidUrl) {
    return NextResponse.json({ error: "Invalid telegram file URL" }, { status: 400 })
  }

  try {
    const response = await fetch(url)
    if (!response.ok) {
      console.error(`Telegram fetch failed: ${response.status} ${response.statusText} for ${url}`)
      return NextResponse.json({ error: "Failed to fetch media from Telegram" }, { status: 502 })
    }

    let contentType = response.headers.get("content-type")
    
    // Improve content-type detection for Telegram files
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
    console.error('Telegram proxy error:', error)
    return NextResponse.json({ error: "Internal server error while proxying media" }, { status: 500 })
  }
}
