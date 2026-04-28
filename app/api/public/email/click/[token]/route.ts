import { NextRequest, NextResponse } from "next/server"

import { claimEmailTrackingEvent, verifyEmailTrackingToken } from "@/lib/server/email-tracking"
import { emitEvent, recordTimelineEvent } from "@/lib/server/events"
import { TimelineEntityType } from "@/lib/shared/prisma-enums"

function isAllowedRedirectUrl(value: string | null): value is string {
  if (!value) return false
  try {
    const url = new URL(value)
    return url.protocol === "https:" || url.protocol === "http:"
  } catch {
    return false
  }
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params
  const result = verifyEmailTrackingToken(decodeURIComponent(token))

  if (!result.valid || result.payload.kind !== "click" || !isAllowedRedirectUrl(result.payload.targetUrl)) {
    return NextResponse.json({ error: "Invalid tracking link" }, { status: 400 })
  }

  const shouldEmit = await claimEmailTrackingEvent(result.payload)
  if (shouldEmit) {
    await recordTimelineEvent({
      workspaceId: result.payload.workspaceId,
      entityType: TimelineEntityType.deal,
      entityId: result.payload.dealId,
      type: "email.link_clicked",
      payload: {
        eventId: result.payload.eventId,
        contactId: result.payload.contactId,
        targetUrl: result.payload.targetUrl,
        via: "email_tracking",
      },
    })

    await emitEvent({
      name: "email.link_clicked",
      workspaceId: result.payload.workspaceId,
      entityType: TimelineEntityType.deal,
      entityId: result.payload.dealId,
      payload: {
        eventId: result.payload.eventId,
        contactId: result.payload.contactId,
        targetUrl: result.payload.targetUrl,
        via: "email_tracking",
      },
    })
  }

  return NextResponse.redirect(result.payload.targetUrl, { status: 302 })
}
