import { describe, expect, it } from "vitest"

import { shouldRefreshUnreadCount } from "../Sidebar"

describe("shouldRefreshUnreadCount", () => {
  it("returns true for delete, block, archive, and unread updates", () => {
    expect(
      shouldRefreshUnreadCount({
        conversationId: "conv-1",
        deletedAt: "2026-03-09T12:00:00.000Z",
      })
    ).toBe(true)

    expect(
      shouldRefreshUnreadCount({
        conversationId: "conv-1",
        blockedAt: "2026-03-09T12:01:00.000Z",
      })
    ).toBe(true)

    expect(
      shouldRefreshUnreadCount({
        conversationId: "conv-1",
        archivedAt: "2026-03-09T12:02:00.000Z",
      })
    ).toBe(true)

    expect(
      shouldRefreshUnreadCount({
        conversationId: "conv-1",
        unreadCount: 0,
      })
    ).toBe(true)
  })

  it("returns false for cosmetic updates that do not affect unread totals", () => {
    expect(
      shouldRefreshUnreadCount({
        conversationId: "conv-1",
        lastMessage: {
          text: "Salom",
          createdAt: "2026-03-09T12:03:00.000Z",
        },
      })
    ).toBe(false)
  })
})
