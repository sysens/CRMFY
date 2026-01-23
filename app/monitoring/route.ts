import { NextRequest, NextResponse } from "next/server"

const SENTRY_HOST = "o4508101743280128.ingest.us.sentry.io"
const SENTRY_PROJECT_IDS = ["4510741220622336"]

export async function POST(request: NextRequest) {
  try {
    const envelope = await request.text()
    const pieces = envelope.split("\n")
    
    if (pieces.length === 0) {
      return NextResponse.json({ error: "Invalid envelope" }, { status: 400 })
    }

    const header = JSON.parse(pieces[0])
    const dsn = new URL(header.dsn)
    const projectId = dsn.pathname.replace("/", "")

    if (dsn.hostname !== SENTRY_HOST) {
      return NextResponse.json({ error: "Invalid Sentry host" }, { status: 400 })
    }

    if (!SENTRY_PROJECT_IDS.includes(projectId)) {
      return NextResponse.json({ error: "Invalid project" }, { status: 400 })
    }

    const sentryUrl = `https://${SENTRY_HOST}/api/${projectId}/envelope/`

    const response = await fetch(sentryUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-sentry-envelope",
      },
      body: envelope,
    })

    return NextResponse.json({}, { status: response.status })
  } catch {
    return NextResponse.json({ error: "Tunnel error" }, { status: 500 })
  }
}
