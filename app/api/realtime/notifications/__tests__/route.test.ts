import { describe, expect, it } from "vitest"

import { GET } from "../route"

describe("GET /api/realtime/notifications", () => {
  it("returns a safe deprecation response for the dead SSE path", async () => {
    const response = await GET()
    const payload = await response.json()

    expect(response.status).toBe(410)
    expect(payload).toEqual({
      error: "Notifications SSE stream is deprecated. Please use Pusher realtime updates.",
      migration: {
        client: "Use usePusher from @/lib/client/use-pusher or useRealtime from @/lib/client/use-realtime",
        channels: [
          "private-workspace-{workspaceId}-inbox",
          "private-workspace-{workspaceId}-deals",
          "private-workspace-{workspaceId}-notifications",
          "private-user-{userId}",
        ],
        events: [
          "notification",
          "conversation_updated",
          "message.created",
          "message.sent",
          "message.read",
        ],
      },
    })
  })
})
