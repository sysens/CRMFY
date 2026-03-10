import { NextRequest, NextResponse } from "next/server"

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
  const dsn = process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN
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

async function readEnvelopeWithLimit(request: NextRequest, maxBytes: number): Promise<string> {
  const contentLengthHeader = request.headers.get("content-length")
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader)
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      throw new PayloadTooLargeError()
    }
  }

  const stream = request.body
  if (!stream) {
    return ""
  }

  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let totalBytes = 0
  let envelope = ""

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

    envelope += decoder.decode(value, { stream: true })
  }

  envelope += decoder.decode()
  return envelope
}

export async function POST(request: NextRequest) {
  try {
    const configuredTarget = getConfiguredSentryTarget()
    if (!configuredTarget) {
      return NextResponse.json({ error: "Sentry tunnel is not configured" }, { status: 503 })
    }

    const envelope = await readEnvelopeWithLimit(request, MAX_ENVELOPE_BYTES)
    const pieces = envelope.split("\n")
    
    if (pieces.length === 0 || !pieces[0]) {
      console.warn("[Sentry Tunnel] Empty envelope received")
      return NextResponse.json({ error: "Empty envelope" }, { status: 400 })
    }

    let header: EnvelopeHeader
    try {
      header = JSON.parse(pieces[0]) as EnvelopeHeader
    } catch {
      console.error("[Sentry Tunnel] Invalid JSON in envelope header:", pieces[0].substring(0, 200))
      return NextResponse.json({ error: "Invalid envelope header" }, { status: 400 })
    }

    if (!header?.dsn) {
      console.warn("[Sentry Tunnel] Missing DSN in header:", header)
      return NextResponse.json({ error: "Missing DSN" }, { status: 400 })
    }

    const dsn = new URL(header.dsn)
    const projectId = dsn.pathname.replace("/", "")

    if (dsn.hostname !== configuredTarget.host) {
      console.warn("[Sentry Tunnel] Invalid host:", dsn.hostname)
      return NextResponse.json({ error: "Invalid Sentry target" }, { status: 400 })
    }

    if (projectId !== configuredTarget.projectId) {
      console.warn("[Sentry Tunnel] Invalid project ID:", projectId)
      return NextResponse.json({ error: "Invalid Sentry target" }, { status: 400 })
    }

    const sentryUrl = `https://${configuredTarget.host}/api/${configuredTarget.projectId}/envelope/`

    try {
      const response = await fetch(sentryUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-sentry-envelope",
        },
        body: envelope,
      })
      return NextResponse.json({}, { status: response.status })
    } catch (fetchError) {
      const message = fetchError instanceof Error ? fetchError.message : "Unknown fetch error"
      console.warn("[Sentry Tunnel] Network error:", message)
      return NextResponse.json({ error: "Sentry upstream unavailable" }, { status: 502 })
    }
  } catch (error) {
    if (error instanceof PayloadTooLargeError) {
      return NextResponse.json({ error: "Envelope too large" }, { status: 413 })
    }

    console.error("[Sentry Tunnel] Unexpected error:", error)
    return NextResponse.json({ error: "Tunnel error" }, { status: 500 })
  }
}
