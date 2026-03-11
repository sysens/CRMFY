import { NextResponse } from "next/server"

/**
 * @deprecated Notifications SSE stream is deprecated. Use Pusher-based realtime updates instead.
 */
export async function GET() {
  return NextResponse.json(
    {
      error: "Notifications SSE stream is deprecated. Please use Pusher realtime updates.",
      migration: {
        client: "Use usePusher from @/lib/client/use-pusher or useRealtime from @/lib/client/use-realtime",
        channels: [
          "private-workspace-{workspaceId}-inbox",
          "private-workspace-{workspaceId}-deals",
          "private-workspace-{workspaceId}-notifications",
          "private-user-{userId}",
        ],
        events: ["notification", "conversation_updated", "message.created", "message.sent", "message.read"],
      },
    },
    { status: 410 }
  )
}
