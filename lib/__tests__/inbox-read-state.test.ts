import { beforeEach, describe, expect, it, vi } from "vitest"

import { prisma } from "@/lib/server/db"
import {
  resetConversationUnreadCountByConversationId,
  setConversationUnreadCount,
} from "@/lib/server/inbox/read-state"
import { broadcastConversationUpdated } from "@/lib/server/realtime"
import { handleInboxRead } from "@/lib/server/telegram/messaging/inbox-read"
import { invalidateConversationsCache } from "@/lib/server/cache/workspace-cache"

vi.mock("@/lib/server/db", () => ({
  prisma: {
    conversation: {
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    message: {
      findMany: vi.fn(),
      updateMany: vi.fn(),
    },
  },
}))

vi.mock("@/lib/server/realtime", () => ({
  broadcastConversationUpdated: vi.fn(),
  broadcastRealtime: vi.fn(),
}))

vi.mock("@/lib/server/cache/workspace-cache", () => ({
  invalidateConversationsCache: vi.fn(),
}))

vi.mock("@/lib/server/logger", () => ({
  logger: {
    info: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}))

const mockConversationFindFirst = vi.mocked(prisma.conversation.findFirst)
const mockConversationUpdate = vi.mocked(prisma.conversation.update)
const mockBroadcastConversationUpdated = vi.mocked(broadcastConversationUpdated)
const mockInvalidateConversationsCache = vi.mocked(invalidateConversationsCache)

type ConversationRecord = {
  id: string
  workspaceId: string
  channelAccountId: string
  externalChatId: string
  contactId: string | null
  dealId: string | null
  leadId: string | null
  assignedUserId: string | null
  lastMessageAt: Date | null
  unreadCount: number
  archivedAt: Date | null
  blockedAt: Date | null
  deletedAt: Date | null
  createdAt: Date
  firstResponseAt: Date | null
  slaBreachAt: Date | null
  resolvedAt: Date | null
  slaStatus: string | null
}

function createConversation(overrides?: Partial<ConversationRecord>): ConversationRecord {
  return {
    id: "conv-1",
    workspaceId: "ws-1",
    channelAccountId: "channel-1",
    externalChatId: "chat-1",
    contactId: null,
    dealId: null,
    leadId: null,
    assignedUserId: null,
    lastMessageAt: new Date("2026-03-06T10:00:00.000Z"),
    unreadCount: 1,
    archivedAt: null,
    blockedAt: null,
    deletedAt: null,
    createdAt: new Date("2026-03-06T09:00:00.000Z"),
    firstResponseAt: null,
    slaBreachAt: null,
    resolvedAt: null,
    slaStatus: "ok",
    ...overrides,
  }
}

describe("resetConversationUnreadCountByConversationId", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("resets unread count and broadcasts when conversation is unread", async () => {
    mockConversationFindFirst.mockResolvedValue(createConversation({ unreadCount: 3 }))
    mockConversationUpdate.mockResolvedValue(createConversation({ unreadCount: 0 }))
    mockBroadcastConversationUpdated.mockResolvedValue()
    mockInvalidateConversationsCache.mockResolvedValue()

    const result = await resetConversationUnreadCountByConversationId({
      workspaceId: "ws-1",
      conversationId: "conv-1",
      source: "test_outgoing_activity",
    })

    expect(result).toBe("conv-1")
    expect(mockConversationUpdate).toHaveBeenCalledWith({
      where: { id: "conv-1" },
      data: { unreadCount: 0 },
    })
    expect(mockBroadcastConversationUpdated).toHaveBeenCalledWith("ws-1", "conv-1", {
      unreadCount: 0,
    })
    expect(mockInvalidateConversationsCache).toHaveBeenCalledWith("ws-1")
  })

  it("skips update when conversation is already read", async () => {
    mockConversationFindFirst.mockResolvedValue(createConversation({ unreadCount: 0 }))

    const result = await resetConversationUnreadCountByConversationId({
      workspaceId: "ws-1",
      conversationId: "conv-1",
      source: "test_outgoing_activity",
    })

    expect(result).toBe("conv-1")
    expect(mockConversationUpdate).not.toHaveBeenCalled()
    expect(mockBroadcastConversationUpdated).not.toHaveBeenCalled()
    expect(mockInvalidateConversationsCache).not.toHaveBeenCalled()
  })
})

describe("setConversationUnreadCount", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("keeps the messages that are still unread after a chat was read partly on the phone", async () => {
    mockConversationFindFirst.mockResolvedValue(createConversation({ unreadCount: 10 }))

    await handleInboxRead({
      type: "inbox_read",
      workspaceId: "ws-1",
      channelAccountId: "channel-1",
      chatId: "42",
      maxId: 7,
      stillUnreadCount: 9,
      timestamp: 0,
    })

    expect(mockConversationUpdate).toHaveBeenCalledWith({ where: { id: "conv-1" }, data: { unreadCount: 9 } })
  })

  it("sets Telegram unread snapshot and broadcasts when count changes", async () => {
    mockConversationFindFirst.mockResolvedValue(createConversation({ unreadCount: 4 }))
    mockConversationUpdate.mockResolvedValue(createConversation({ unreadCount: 2 }))
    mockBroadcastConversationUpdated.mockResolvedValue()
    mockInvalidateConversationsCache.mockResolvedValue()

    const result = await setConversationUnreadCount({
      workspaceId: "ws-1",
      channelAccountId: "channel-1",
      externalChatIds: ["chat-1", "100chat-1"],
      unreadCount: 2,
      source: "telegram_unread_snapshot",
    })

    expect(result).toBe("conv-1")
    expect(mockConversationFindFirst).toHaveBeenCalledWith({
      where: {
        workspaceId: "ws-1",
        channelAccountId: "channel-1",
        externalChatId: { in: ["chat-1", "100chat-1"] },
      },
      select: { id: true, unreadCount: true },
    })
    expect(mockConversationUpdate).toHaveBeenCalledWith({
      where: { id: "conv-1" },
      data: { unreadCount: 2 },
    })
    expect(mockBroadcastConversationUpdated).toHaveBeenCalledWith("ws-1", "conv-1", {
      unreadCount: 2,
    })
    expect(mockInvalidateConversationsCache).toHaveBeenCalledWith("ws-1")
  })

  it("skips snapshot update when unread count is already synced", async () => {
    mockConversationFindFirst.mockResolvedValue(createConversation({ unreadCount: 2 }))

    const result = await setConversationUnreadCount({
      workspaceId: "ws-1",
      channelAccountId: "channel-1",
      externalChatIds: ["chat-1"],
      unreadCount: 2,
      source: "telegram_unread_snapshot",
    })

    expect(result).toBe("conv-1")
    expect(mockConversationUpdate).not.toHaveBeenCalled()
    expect(mockBroadcastConversationUpdated).not.toHaveBeenCalled()
    expect(mockInvalidateConversationsCache).not.toHaveBeenCalled()
  })
})
