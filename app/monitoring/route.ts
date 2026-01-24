import { NextRequest, NextResponse } from "next/server"

const SENTRY_HOST = "o4508101743280128.ingest.us.sentry.io"
const SENTRY_PROJECT_IDS = ["4510741220622336"]

export async function POST(request: NextRequest) {
  try {
    const envelope = await request.text()
    const pieces = envelope.split("\n")
    
    if (pieces.length === 0 || !pieces[0]) {
      console.warn("[Sentry Tunnel] Empty envelope received")
      return NextResponse.json({ error: "Empty envelope" }, { status: 400 })
    }

    let header
    try {
      header = JSON.parse(pieces[0])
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

    if (dsn.hostname !== SENTRY_HOST) {
      console.warn("[Sentry Tunnel] Invalid host:", dsn.hostname)
      return NextResponse.json({ error: "Invalid Sentry host", host: dsn.hostname }, { status: 400 })
    }

    if (!SENTRY_PROJECT_IDS.includes(projectId)) {
      console.warn("[Sentry Tunnel] Invalid project ID:", projectId)
      return NextResponse.json({ error: "Invalid project", projectId }, { status: 400 })
    }

    const sentryUrl = `https://${SENTRY_HOST}/api/${projectId}/envelope/`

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
      const err = fetchError as { cause?: { code?: string } }
      if (err?.cause?.code === "ENOTFOUND") {
        console.warn("[Sentry Tunnel] Network error - DNS lookup failed (no internet or Sentry unreachable)")
        return NextResponse.json({}, { status: 200 })
      }
      throw fetchError
    }
  } catch (error) {
    console.error("[Sentry Tunnel] Unexpected error:", error)
    return NextResponse.json({ error: "Tunnel error", message: String(error) }, { status: 500 })
  }
}
