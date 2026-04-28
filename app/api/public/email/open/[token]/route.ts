import { NextRequest, NextResponse } from "next/server"

import {
  claimEmailTrackingEvent,
  emailTrackingPixel,
  verifyEmailTrackingToken,
} from "@/lib/server/email-tracking"
import { emitEvent, recordTimelineEvent } from "@/lib/server/events"
import { TimelineEntityType } from "@/lib/shared/prisma-enums"

const PIXEL_HEADERS = {
  "Content-Type": "image/gif",
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
  Pragma: "no-cache",
  Expires: "0",
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params
  const result = verifyEmailTrackingToken(decodeURIComponent(token))

  if (result.valid && result.payload.kind === "open") {
    const shouldEmit = await claimEmailTrackingEvent(result.payload)
    if (shouldEmit) {
      await recordTimelineEvent({
        workspaceId: result.payload.workspaceId,
        entityType: TimelineEntityType.deal,
        entityId: result.payload.dealId,
        type: "email.opened",
        payload: {
          eventId: result.payload.eventId,
          contactId: result.payload.contactId,
          via: "email_tracking",
        },
      })

      await emitEvent({
        name: "email.opened",
        workspaceId: result.payload.workspaceId,
        entityType: TimelineEntityType.deal,
        entityId: result.payload.dealId,
        payload: {
          eventId: result.payload.eventId,
          contactId: result.payload.contactId,
          via: "email_tracking",
        },
      })
    }
  }

  return new NextResponse(emailTrackingPixel, { status: 200, headers: PIXEL_HEADERS })
}
