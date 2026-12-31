import { beforeEach, describe, expect, it, vi } from "vitest"

const { conversationFindFirst, conversationFindUnique, conversationUpdateMany, messageCount, messageUpdateMany } = vi.hoisted(() => ({
  conversationFindFirst: vi.fn(),
  conversationFindUnique: vi.fn(),
  conversationUpdateMany: vi.fn(),
  messageCount: vi.fn(),
  messageUpdateMany: vi.fn(),
}))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    conversation: {
      findFirst: conversationFindFirst,
      findUnique: conversationFindUnique,
      updateMany: conversationUpdateMany,
    },
    message: {
      count: messageCount,
      updateMany: messageUpdateMany,
    },
    $transaction: vi.fn(async (operations: unknown[]) => Promise.all(operations)),
  },
}))

it("a deleted chat starts from zero unread when the customer writes again", async () => {
  const { deleteConversationCascade } = await import("@/lib/server/services/conversation.repository")
  await deleteConversationCascade("ws-1", "conv-1")

  expect(conversationUpdateMany).toHaveBeenCalledWith(
    expect.objectContaining({ data: { deletedAt: expect.any(Date), unreadCount: 0 } })
  )
})

describe("updateConversationUnreadState", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    conversationUpdateMany.mockResolvedValue({ count: 1 })
  })

  it("recomputes unread from inbound messages newer than the client cutoff", async () => {
    conversationFindFirst.mockResolvedValue({
      unreadCount: 4,
      lastMessageAt: new Date("2026-10-02T10:10:00.000Z"),
    })
    messageCount.mockResolvedValue(1)

    const { updateConversationUnreadState } = await import("@/lib/server/services/conversation.repository")
    const result = await updateConversationUnreadState("conv-1", "ws-1", new Date("2026-10-02T10:05:00.000Z"))

    expect(messageCount).toHaveBeenCalledWith({
      where: expect.objectContaining({
        conversationId: "conv-1",
        workspaceId: "ws-1",
        direction: "in",
        deletedAt: null,
        createdAt: { gt: new Date("2026-10-02T10:05:00.000Z") },
      }),
    })
    expect(conversationUpdateMany).toHaveBeenCalledWith({
      where: { id: "conv-1", workspaceId: "ws-1", unreadCount: 4 },
      data: { unreadCount: 1 },
    })
    expect(result).toEqual({ count: 1, unreadCount: 1 })
  })

  it("resets to zero when the cutoff covers the latest message", async () => {
    conversationFindFirst.mockResolvedValue({
      unreadCount: 2,
      lastMessageAt: new Date("2026-10-02T10:00:00.000Z"),
    })

    const { updateConversationUnreadState } = await import("@/lib/server/services/conversation.repository")
    const result = await updateConversationUnreadState("conv-1", "ws-1", new Date("2026-10-02T10:00:00.000Z"))

    expect(messageCount).not.toHaveBeenCalled()
    expect(result).toEqual({ count: 1, unreadCount: 0 })
  })

  it("is a no-op when nothing is unread", async () => {
    conversationFindFirst.mockResolvedValue({ unreadCount: 0, lastMessageAt: null })

    const { updateConversationUnreadState } = await import("@/lib/server/services/conversation.repository")
    const result = await updateConversationUnreadState("conv-1", "ws-1", null)

    expect(conversationUpdateMany).not.toHaveBeenCalled()
    expect(result).toEqual({ count: 0, unreadCount: 0 })
  })
})
