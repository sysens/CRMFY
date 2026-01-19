import { NextResponse } from "next/server"

/**
 * @deprecated SSE stream is deprecated. Use Pusher for realtime updates.
 * 
 * Client-side: Use the usePusher hook from @/lib/client/hooks/use-pusher
 * 
 * Migration guide:
 * 1. Import { usePusher } from '@/lib/client/hooks/use-pusher'
 * 2. Subscribe to workspace channel: `workspace-${workspaceId}`
 * 3. Listen for events: new_message, deal_updated, notification, etc.
 */
export async function GET() {
  return NextResponse.json(
    { 
      error: "SSE stream is deprecated. Please use Pusher for realtime updates.",
      migration: {
        client: "Use usePusher hook from @/lib/client/hooks/use-pusher",
        channel: "workspace-{workspaceId}",
        events: ["new_message", "deal_updated", "contact_updated", "notification", "task_reminder"]
      }
    }, 
    { status: 410 }
  )
}
