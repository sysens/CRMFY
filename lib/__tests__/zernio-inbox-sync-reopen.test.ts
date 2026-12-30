import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  conversationFindMany: vi.fn(),
  conversationUpdate: vi.fn(),
  setZernioConversationStatus: vi.fn(),
  syncZernioMessage: vi.fn(),
}))

vi.mock("@/lib/server/redis", () => ({
  redis: {
    set: vi.fn(async () => "OK"),
    get: vi.fn(async () => null),
    del: vi.fn(async () => 1),
    eval: vi.fn(async () => 1),
  },
}))
vi.mock("@/lib/server/db", () => ({
  prisma: {
    channelAccount: {
      findFirst: vi.fn(async () => ({
        id: "ca-1",
        workspaceId: "ws-1",
        userId: null,
        provider: "instagram",
        externalId: "social-1",
        accessTokenEncrypted: "key",
        credentials: { zernioApiKey: true },
        createdAt: new Date("2026-12-01T00:00:00.000Z"),
      })),
    },
    conversation: { findMany: mocks.conversationFindMany, updateMany: vi.fn() },
    message: { findMany: vi.fn(async () => []) },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({ conversation: { update: mocks.conversationUpdate } })
    ),
  },
}))
vi.mock("@/lib/server/logger", () => ({
  logger: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}))
vi.mock("@/lib/server/cache/workspace-cache", () => ({
  invalidateConversationsCache: vi.fn(async () => {}),
}))
vi.mock("@/lib/server/events", () => ({
  emitEvent: vi.fn(async () => {}),
  recordTimelineEvent: vi.fn(async () => null),
}))
vi.mock("@/lib/server/inbox/read-state", () => ({
  resetConversationUnreadCountByConversationId: vi.fn(async () => null),
}))
vi.mock("@/lib/server/zernio-inbox-media", () => ({
  copyZernioMessageMedia: vi.fn(async () => new Map()),
}))
vi.mock("@/lib/server/lead-sources", () => ({ ensureLeadSource: vi.fn(async () => ({ id: "ls-1" })) }))
vi.mock("@/lib/server/realtime", () => ({ broadcastRealtime: vi.fn(async () => {}) }))
vi.mock("@/lib/server/services/contact/contact.repository", () => ({
  restoreContactOnInbound: vi.fn(async ({ contactId }: { contactId: string }) => contactId),
}))
vi.mock("@/lib/server/services/inbox-lead-bridge", () => ({
  ensureLeadForConversation: vi.fn(async () => {}),
}))
vi.mock("@/lib/server/zernio-inbox-config", () => ({
  getZernioChannelConfig: vi.fn(() => ({ apiKey: "key", platform: "instagram", accountId: "social-1" })),
  readZernioCredentials: vi.fn(() => ({})),
}))
vi.mock("@/lib/server/zernio-inbox-actions", () => ({
  setZernioConversationStatus: mocks.setZernioConversationStatus,
}))
vi.mock("@/lib/server/zernio-inbox-client", () => ({
  ZernioInboxRateLimitError: class extends Error {},
  listInboxConversations: vi.fn(async () => ({
    data: [{ id: "zc-1", status: "archived", updatedTime: "2026-12-29T10:00:00.000Z" }],
  })),
  listInboxConversationMessages: vi.fn(async () => ({ messages: [{ id: "zm-1" }] })),
}))
vi.mock("@/lib/server/zernio-inbox-persistence", () => ({
  ensureZernioContact: vi.fn(async () => "contact-1"),
  hasUsableZernioParticipantIdentity: vi.fn(() => true),
  isZernioPlaceholderName: vi.fn(() => false),
  splitZernioMessageAttachments: vi.fn((message: unknown) => [message]),
  syncZernioMessage: mocks.syncZernioMessage,
  upsertZernioConversation: vi.fn(async () => ({ id: "conv-1" })),
  zernioConversationWithSenderNameFallback: vi.fn((conversation: unknown) => conversation),
}))

import { syncConnectedZernioInboxes } from "@/lib/server/zernio-inbox-sync"

const localConversation = {
  externalChatId: "zc-1",
  lastMessageAt: new Date("2026-12-28T10:00:00.000Z"),
  contact: { name: "Ali" },
}

function outcome(createdIncoming: boolean, createdAt = new Date()) {
  return {
    createdIncoming,
    newRealtimeMessage: { id: "m-1", direction: createdIncoming ? "in" : "out", createdAt },
  }
}

describe("Zernio sync of a remotely archived conversation", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.conversationFindMany.mockResolvedValue([localConversation])
    mocks.syncZernioMessage.mockResolvedValue(outcome(true))
    mocks.setZernioConversationStatus.mockResolvedValue(true)
  })

  const sync = () => syncConnectedZernioInboxes({ channelAccountId: "ca-1", workspaceId: "ws-1" })

  it("reopens a known chat, here and in Zernio, when the client writes again", async () => {
    expect((await sync()).errors).toEqual([])

    expect(mocks.conversationUpdate).toHaveBeenCalledWith({
      where: { id: "conv-1" },
      data: { archivedAt: null },
    })
    expect(mocks.setZernioConversationStatus).toHaveBeenCalledWith(
      expect.objectContaining({ conversationId: "zc-1", status: "active" })
    )
  })

  it.each([
    ["the new message is outgoing", [localConversation], outcome(false)],
    ["it is the first import of an archived chat", [], outcome(true)],
    ["only a file of an old message was added", [localConversation], outcome(true, new Date("2026-12-20T10:00:00.000Z"))],
  ])("keeps it archived when %s", async (_case, localRows, synced) => {
    mocks.conversationFindMany.mockResolvedValue(localRows)
    mocks.syncZernioMessage.mockResolvedValue(synced)

    expect((await sync()).errors).toEqual([])

    for (const [{ data }] of mocks.conversationUpdate.mock.calls) expect(data).not.toHaveProperty("archivedAt")
    expect(mocks.setZernioConversationStatus).not.toHaveBeenCalled()
  })
})
