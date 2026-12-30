import { NextRequest, NextResponse } from "next/server"
import { getServerSentryDsn, isSentryEnabledForCurrentRuntime } from "@/lib/shared/sentry-runtime"

interface EnvelopeHeader {
  dsn?: string
}

interface SentryTarget {
  host: string
  projectId: string
}

const MAX_ENVELOPE_BYTES = 1024 * 1024

class PayloadTooLargeError extends Error {
  constructor() {
    super("Sentry envelope too large")
    this.name = "PayloadTooLargeError"
  }
}

function getConfiguredSentryTarget(): SentryTarget | null {
  const dsn = getServerSentryDsn()
  if (!dsn) return null

  try {
    const parsed = new URL(dsn)
    const projectId = parsed.pathname.replace("/", "")
    if (!projectId) return null
    return { host: parsed.hostname, projectId }
  } catch {
    return null
  }
}

// Baytlar o'zgarishsiz uzatiladi: Replay yozuvi envelope ichida gzip (binary) bo'lib keladi
async function readEnvelopeWithLimit(request: NextRequest, maxBytes: number): Promise<Buffer<ArrayBuffer>> {
  const contentLengthHeader = request.headers.get("content-length")
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader)
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      throw new PayloadTooLargeError()
    }
  }

  const stream = request.body
  if (!stream) {
    return Buffer.alloc(0)
  }

  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  let totalBytes = 0

  while (true) {
    const { done, value } = await reader.read()
    if (done) {
      break
    }

    if (!value) {
      continue
    }

    totalBytes += value.byteLength
    if (totalBytes > maxBytes) {
      throw new PayloadTooLargeError()
    }

    chunks.push(value)
  }

  return Buffer.concat(chunks, totalBytes)
}

export async function POST(request: NextRequest) {
  try {
    if (!isSentryEnabledForCurrentRuntime()) {
      return new NextResponse(null, { status: 204 })
    }

    const configuredTarget = getConfiguredSentryTarget()
    if (!configuredTarget) {
      return new NextResponse(null, { status: 204 })
    }

    const envelope = await readEnvelopeWithLimit(request, MAX_ENVELOPE_BYTES)
    const headerEnd = envelope.indexOf("\n")
    const headerLine = envelope.toString("utf8", 0, headerEnd === -1 ? envelope.length : headerEnd)

    if (!headerLine) {
      console.warn("[Sentry Tunnel] Empty envelope received")
      return NextResponse.json({ error: "Empty envelope" }, { status: 400 })
    }

    let header: EnvelopeHeader
    try {
      header = JSON.parse(headerLine) as EnvelopeHeader
    } catch {
      console.error("[Sentry Tunnel] Invalid JSON in envelope header:", headerLine.substring(0, 200))
      return new NextResponse(null, { status: 204 })
    }

    if (!header?.dsn) {
      console.warn("[Sentry Tunnel] Missing DSN in header:", header)
      return new NextResponse(null, { status: 204 })
    }

    const dsn = new URL(header.dsn)
    const projectId = dsn.pathname.replace("/", "")

    if (dsn.hostname !== configuredTarget.host) {
      console.warn("[Sentry Tunnel] Invalid host:", dsn.hostname)
      return new NextResponse(null, { status: 204 })
    }

    if (projectId !== configuredTarget.projectId) {
      console.warn("[Sentry Tunnel] Invalid project ID:", projectId)
      return new NextResponse(null, { status: 204 })
    }

    const sentryUrl = `https://${configuredTarget.host}/api/${configuredTarget.projectId}/envelope/`

    try {
      await fetch(sentryUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-sentry-envelope",
        },
        body: envelope,
      })
      return new NextResponse(null, { status: 204 })
    } catch (fetchError) {
      const message = fetchError instanceof Error ? fetchError.message : "Unknown fetch error"
      console.warn("[Sentry Tunnel] Network error:", message)
      return new NextResponse(null, { status: 204 })
    }
  } catch (error) {
    if (error instanceof PayloadTooLargeError) {
      return NextResponse.json({ error: "Envelope too large" }, { status: 413 })
    }

    console.error("[Sentry Tunnel] Unexpected error:", error)
    return NextResponse.json({ error: "Tunnel error" }, { status: 500 })
  }
}
