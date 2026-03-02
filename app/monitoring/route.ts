import { NextRequest, NextResponse } from "next/server"

interface EnvelopeHeader {
  dsn?: string
}

interface SentryTarget {
  host: string
  projectId: string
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

export async function POST(request: NextRequest) {
  try {
    const envelope = await request.text()
    const pieces = envelope.split("\n")
    
    if (pieces.length === 0 || !pieces[0]) {
      console.warn("[Sentry Tunnel] Empty envelope received")
      return NextResponse.json({ error: "Empty envelope" }, { status: 400 })
    }

    let header: EnvelopeHeader
    try {
      header = JSON.parse(pieces[0]) as EnvelopeHeader
    } catch (parseError) {
      console.error("[Sentry Tunnel] Invalid JSON in envelope header:", pieces[0].substring(0, 200))
      return NextResponse.json({ error: "Invalid JSON", received: pieces[0].substring(0, 100) }, { status: 400 })
    }

    if (!header?.dsn) {
      console.warn("[Sentry Tunnel] Missing DSN in header:", header)
      return NextResponse.json({ error: "Missing DSN" }, { status: 400 })
    }

    const dsn = new URL(header.dsn)
    const projectId = dsn.pathname.replace("/", "")
    const configuredTarget = getConfiguredSentryTarget()

    if (configuredTarget && dsn.hostname !== configuredTarget.host) {
      console.warn("[Sentry Tunnel] Invalid host:", dsn.hostname)
      return NextResponse.json({ error: "Invalid Sentry host", host: dsn.hostname }, { status: 400 })
    }

    if (configuredTarget && projectId !== configuredTarget.projectId) {
      console.warn("[Sentry Tunnel] Invalid project ID:", projectId)
      return NextResponse.json({ error: "Invalid project", projectId }, { status: 400 })
    }

    const sentryHost = configuredTarget?.host ?? dsn.hostname
    const sentryUrl = `https://${sentryHost}/api/${projectId}/envelope/`

    try {
      const response = await fetch(sentryUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-sentry-envelope",
        },
        body: envelope,
      })
      return NextResponse.json({}, { status: response.status })
      } catch (fetchError: unknown) {
        console.warn("[Sentry Tunnel] Network error (expected in local dev):", (fetchError as Error)?.message)
        return NextResponse.json({}, { status: 200 })
      }
  } catch (error) {
    console.error("[Sentry Tunnel] Unexpected error:", error)
    return NextResponse.json({ error: "Tunnel error", message: String(error) }, { status: 500 })
  }
}
