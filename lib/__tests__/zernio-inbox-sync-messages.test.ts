import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  conversationFindMany: vi.fn(),
  conversationUpdate: vi.fn(),
  conversationUpdateMany: vi.fn(),
  messageFindMany: vi.fn(),
  listMessages: vi.fn(),
  syncZernioMessage: vi.fn(),
  copyMedia: vi.fn(),
  emitEvent: vi.fn(async () => {}),
  recordTimelineEvent: vi.fn(async () => null),
  resetUnread: vi.fn(async () => null),
  conversationFindFirst: vi.fn(),
  listConversations: vi.fn(),
  upsertConversation: vi.fn(),
  restoreContact: vi.fn(),
  ensureLead: vi.fn(async () => {}),
  broadcast: vi.fn(async () => {}),
}))

vi.mock("@/lib/server/redis", () => ({
  redis: {
    set: vi.fn(async () => "OK"),
    get: vi.fn(async () => null),
    del: vi.fn(async () => 0),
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
        createdAt: new Date("2026-12-29T09:30:00.000Z"),
      })),
    },
    conversation: {
      findMany: mocks.conversationFindMany,
      findFirst: mocks.conversationFindFirst,
      updateMany: mocks.conversationUpdateMany,
    },
    message: { findMany: mocks.messageFindMany },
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
  emitEvent: mocks.emitEvent,
  recordTimelineEvent: mocks.recordTimelineEvent,
}))
vi.mock("@/lib/server/inbox/read-state", () => ({
  resetConversationUnreadCountByConversationId: mocks.resetUnread,
}))
vi.mock("@/lib/server/lead-sources", () => ({ ensureLeadSource: vi.fn(async () => ({ id: "ls-1" })) }))
vi.mock("@/lib/server/realtime", () => ({ broadcastRealtime: mocks.broadcast }))
vi.mock("@/lib/server/services/contact/contact.repository", () => ({ restoreContactOnInbound: mocks.restoreContact }))
vi.mock("@/lib/server/services/inbox-lead-bridge", () => ({ ensureLeadForConversation: mocks.ensureLead }))
vi.mock("@/lib/server/zernio-inbox-config", () => ({
  getZernioChannelConfig: vi.fn(() => ({ apiKey: "key", platform: "instagram", accountId: "social-1" })),
  readZernioCredentials: vi.fn(() => ({})),
}))
vi.mock("@/lib/server/zernio-inbox-actions", () => ({ setZernioConversationStatus: vi.fn() }))
vi.mock("@/lib/server/zernio-inbox-media", () => ({ copyZernioMessageMedia: mocks.copyMedia }))
vi.mock("@/lib/server/zernio-inbox-client", () => ({
  ZernioInboxRateLimitError: class extends Error {},
  listInboxConversations: mocks.listConversations,
  listInboxConversationMessages: mocks.listMessages,
}))
vi.mock("@/lib/server/zernio-inbox-persistence", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/zernio-inbox-persistence")>()),
  ensureZernioContact: vi.fn(async () => "contact-1"),
  hasUsableZernioParticipantIdentity: vi.fn(() => true),
  isZernioPlaceholderName: vi.fn(() => false),
  syncZernioMessage: mocks.syncZernioMessage,
  upsertZernioConversation: mocks.upsertConversation,
  zernioConversationWithSenderNameFallback: vi.fn((conversation: unknown) => conversation),
}))

import { refreshZernioConversationMessages, syncConnectedZernioInboxes } from "@/lib/server/zernio-inbox-sync"

type TestMessage = {
  id: string
  direction: "incoming" | "outgoing"
  createdAt: string
  attachments?: { type: string; url: string }[]
  attachmentSource?: object
}

const message = (id: string, createdAt: string, direction: TestMessage["direction"] = "incoming"): TestMessage => ({
  id,
  direction,
  createdAt,
})
const knownChat = {
  externalChatId: "zc-1",
  lastMessageAt: new Date("2026-12-29T09:00:00.000Z"),
  contact: { name: "Ali" },
}

describe("Zernio message sync", () => {
  let storedIds: string[]
  let storedMedia: Record<string, string>

  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers({ now: new Date("2026-12-29T10:01:00.000Z"), toFake: ["Date"] })
    storedIds = []
    storedMedia = {}
    mocks.conversationFindMany.mockResolvedValue([knownChat])
    mocks.listConversations.mockResolvedValue({
      data: [{ id: "zc-1", status: "active", updatedTime: "2026-12-29T10:00:00.000Z" }],
    })
    mocks.upsertConversation.mockResolvedValue({ id: "conv-1", deletedAt: null })
    mocks.restoreContact.mockImplementation(async ({ contactId }: { contactId: string }) => contactId)
    mocks.copyMedia.mockResolvedValue(new Map())
    mocks.messageFindMany.mockImplementation(async (args: { where: { externalMessageId: { in: string[] } } }) =>
      args.where.externalMessageId.in
        .filter((id) => storedIds.includes(id))
        .map((externalMessageId) => ({ externalMessageId, mediaUrl: storedMedia[externalMessageId] ?? null }))
    )
    mocks.syncZernioMessage.mockImplementation(
      async (_tx: unknown, _account: unknown, _conversationId: string, item: TestMessage) =>
        storedIds.includes(item.id)
          ? { createdIncoming: false }
          : {
              createdIncoming: item.direction === "incoming",
              isExtraAttachment: item.attachmentSource !== undefined,
              newRealtimeMessage: {
                id: `m-${item.id}`,
                direction: item.direction === "incoming" ? "in" : "out",
                createdAt: new Date(item.createdAt),
              },
            }
    )
  })

  afterEach(() => vi.useRealTimers())

  const sync = async () => {
    const result = await syncConnectedZernioInboxes({ channelAccountId: "ca-1", workspaceId: "ws-1", messageLimit: 2 })
    expect(result.errors).toEqual([])
    return result
  }
  const syncedIds = () => mocks.syncZernioMessage.mock.calls.map((call) => (call[3] as TestMessage).id)

  it("pages back from the newest message to the stored one and announces only the new one", async () => {
    storedIds = ["z1"]
    mocks.copyMedia.mockResolvedValue(new Map([["z4", "https://cdn.test/ws-1/z4.jpg"]]))
    mocks.listMessages
      .mockResolvedValueOnce({
        messages: [message("z4", "2026-12-29T10:00:00.000Z"), message("z3", "2026-12-20T10:00:00.000Z")],
        pagination: { hasMore: true, nextCursor: "page-2" },
      })
      .mockResolvedValueOnce({
        messages: [message("z2", "2026-12-19T10:00:00.000Z"), message("z1", "2026-12-18T10:00:00.000Z")],
        pagination: { hasMore: true, nextCursor: "page-3" },
      })

    expect((await sync()).messages).toBe(4)

    expect(mocks.listMessages.mock.calls.map((call) => call[2])).toEqual([
      expect.objectContaining({ sortOrder: "desc", cursor: undefined }),
      expect.objectContaining({ sortOrder: "desc", cursor: "page-2" }),
    ])
    expect(syncedIds()).toEqual(["z1", "z2", "z3", "z4"])
    expect(mocks.copyMedia.mock.calls[0]?.[0].messages.map((item: TestMessage) => item.id)).toEqual(["z2", "z3", "z4"])
    expect(mocks.syncZernioMessage.mock.calls[3]?.[4]).toBe("https://cdn.test/ws-1/z4.jpg")

    expect(mocks.conversationUpdate).toHaveBeenCalledTimes(1)
    expect(mocks.conversationUpdate).toHaveBeenCalledWith({
      where: { id: "conv-1" },
      data: {
        unreadCount: { increment: 1 },
        slaStatus: "ok",
        slaBreachAt: new Date("2026-12-29T11:00:00.000Z"),
      },
    })
    expect(mocks.conversationUpdateMany).not.toHaveBeenCalled()
    expect(mocks.emitEvent).toHaveBeenCalledTimes(1)
    expect(mocks.emitEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "message.received",
        payload: { conversationId: "conv-1", messageId: "m-z4", channel: "instagram" },
      })
    )
    expect(mocks.recordTimelineEvent).toHaveBeenCalledTimes(1)
    expect(mocks.resetUnread).not.toHaveBeenCalled()
  })

  it("does not stop at a message sent from the CRM while older customer messages are missing", async () => {
    storedIds = ["crm-1", "z1"]
    mocks.listMessages
      .mockResolvedValueOnce({
        messages: [message("z3", "2026-12-29T10:00:00.000Z"), message("crm-1", "2026-12-20T10:00:00.000Z", "outgoing")],
        pagination: { hasMore: true, nextCursor: "page-2" },
      })
      .mockResolvedValueOnce({
        messages: [message("z2", "2026-12-19T10:00:00.000Z"), message("z1", "2026-12-18T10:00:00.000Z")],
        pagination: { hasMore: true, nextCursor: "page-3" },
      })

    await sync()

    expect(syncedIds()).toEqual(["z1", "z2", "crm-1", "z3"])
  })

  it("copies again the files of stored messages that still use a temporary link", async () => {
    storedIds = ["z1", "z2"]
    storedMedia = { z1: "https://cdn.test/temporary", z2: "https://r2.test/ws-1/instagram/photo.jpg" }
    mocks.listMessages.mockResolvedValue({
      messages: [
        message("z3", "2026-12-29T10:00:00.000Z"),
        message("z2", "2026-12-20T10:00:00.000Z"),
        message("z1", "2026-12-19T10:00:00.000Z"),
      ],
    })

    await sync()

    const input = mocks.copyMedia.mock.calls[0]?.[0]
    expect(input.messages.map((item: TestMessage) => item.id)).toEqual(["z3"])
    expect(input.retryMessages.map((item: TestMessage) => item.id)).toEqual(["z1"])
  })

  it("imports only the newest page of an unknown chat and stays silent about its history", async () => {
    mocks.conversationFindMany.mockResolvedValue([])
    mocks.listMessages.mockResolvedValue({
      messages: [message("z2", "2026-12-29T09:40:00.000Z"), message("z1", "2026-12-29T09:00:00.000Z")],
      pagination: { hasMore: true, nextCursor: "page-2" },
    })

    await sync()

    expect(mocks.listMessages).toHaveBeenCalledTimes(1)
    expect(syncedIds()).toEqual(["z1", "z2"])
    // the unread count of a new chat comes from Zernio, only the response deadline starts here
    expect(mocks.conversationUpdate).toHaveBeenCalledTimes(1)
    expect(mocks.conversationUpdate).toHaveBeenCalledWith({
      where: { id: "conv-1" },
      data: { slaStatus: "ok", slaBreachAt: new Date("2026-12-29T10:40:00.000Z") },
    })
    // z1 is older than the connection itself
    expect(mocks.emitEvent.mock.calls.flat()).toEqual([
      expect.objectContaining({ payload: expect.objectContaining({ messageId: "m-z2" }) }),
    ])
  })

  it("saves every file of a message but starts the automations once", async () => {
    storedIds = ["z1"]
    mocks.listMessages.mockResolvedValue({
      messages: [
        {
          ...message("z2", "2026-12-29T10:00:00.000Z"),
          attachments: [
            { type: "image", url: "https://cdn.test/1" },
            { type: "image", url: "https://cdn.test/2" },
          ],
        },
        message("z1", "2026-12-18T10:00:00.000Z"),
      ],
    })

    await sync()

    expect(syncedIds()).toEqual(["z1", "z2", "z2#1"])
    expect(mocks.broadcast).toHaveBeenCalledTimes(2)
    expect(mocks.emitEvent).toHaveBeenCalledTimes(1)
  })

  it("brings back a deleted chat and its deleted contact only for a new message", async () => {
    mocks.upsertConversation.mockResolvedValue({ id: "conv-1", deletedAt: new Date("2026-12-29T09:30:00.000Z") })
    mocks.restoreContact.mockResolvedValue("contact-live")
    mocks.listMessages.mockResolvedValue({ messages: [message("old", "2026-12-20T10:00:00.000Z")] })

    await sync()
    expect(mocks.conversationUpdate).not.toHaveBeenCalled()
    expect(mocks.restoreContact).not.toHaveBeenCalled()

    mocks.listMessages.mockResolvedValue({ messages: [message("new", "2026-12-29T10:00:00.000Z")] })

    await sync()
    expect(mocks.conversationUpdate).toHaveBeenCalledWith({ where: { id: "conv-1" }, data: { deletedAt: null } })
    expect(mocks.conversationUpdate).toHaveBeenCalledWith({ where: { id: "conv-1" }, data: { contactId: "contact-live" } })
    expect(mocks.ensureLead).toHaveBeenCalledWith(expect.objectContaining({ contactId: "contact-live" }))
  })

  it("opens no lead and shows no new message for imported history", async () => {
    mocks.conversationFindMany.mockResolvedValue([])
    mocks.listMessages.mockResolvedValue({ messages: [message("z1", "2026-12-20T10:00:00.000Z")] })

    await sync()

    expect(syncedIds()).toEqual(["z1"])
    expect(mocks.ensureLead).not.toHaveBeenCalled()
    expect(mocks.broadcast).not.toHaveBeenCalled()
  })

  it("goes on with the other chats when one of them fails", async () => {
    mocks.listConversations.mockResolvedValue({
      data: ["zc-broken", "zc-1"].map((id) => ({ id, status: "active", updatedTime: "2026-12-29T10:00:00.000Z" })),
    })
    mocks.listMessages.mockImplementation(async (_key: string, conversationId: string) => {
      // an id with "429" in the text is not a rate limit
      if (conversationId === "zc-broken") throw new Error("Zernio 404: 17842900")
      return { messages: [message("z1", "2026-12-29T10:00:00.000Z")] }
    })

    const result = await syncConnectedZernioInboxes({ channelAccountId: "ca-1", workspaceId: "ws-1" })

    expect(result).toMatchObject({
      conversations: 1,
      rateLimited: false,
      errors: ["ca-1/zc-broken: Zernio 404: 17842900"],
    })
    expect(syncedIds()).toEqual(["z1"])
  })

  describe("list of chats", () => {
    // Newest first, as Zernio answers; every page holds one chat and leads to the next one.
    const pageOf = (id: string, updatedTime: string) => ({
      data: [{ id, status: "active", updatedTime }],
      pagination: { hasMore: true, nextCursor: `after-${id}` },
    })
    const askedCursors = () => mocks.listConversations.mock.calls.map((call) => call[1].cursor)
    const syncedChats = () => mocks.listMessages.mock.calls.map((call) => call[1])

    beforeEach(() => {
      mocks.listMessages.mockResolvedValue({ messages: [message("z1", "2026-12-29T10:00:00.000Z")] })
      mocks.conversationFindMany.mockImplementation(async (args: { where: { externalChatId: { in: string[] } } }) =>
        [knownChat].filter((chat) => args.where.externalChatId.in.includes(chat.externalChatId))
      )
    })

    it("is read page by page until a chat that has not changed, older pages first", async () => {
      mocks.listConversations
        .mockResolvedValueOnce(pageOf("zc-3", "2026-12-29T10:00:00.000Z"))
        .mockResolvedValueOnce(pageOf("zc-2", "2026-12-29T09:30:00.000Z"))
        .mockResolvedValueOnce(pageOf("zc-1", "2026-12-29T09:00:00.000Z"))

      await sync()

      expect(askedCursors()).toEqual([undefined, "after-zc-3", "after-zc-2"])
      expect(syncedChats()).toEqual(["zc-2", "zc-3"])
    })

    it("saves the pages it has read when the next one fails, and asks for that page again later", async () => {
      const firstPage = {
        data: ["zc-4", "zc-3"].map((id) => ({ id, status: "active", updatedTime: "2026-12-29T10:00:00.000Z" })),
        pagination: { hasMore: true, nextCursor: "after-zc-3" },
      }
      mocks.listConversations.mockResolvedValueOnce(firstPage).mockRejectedValueOnce(new Error("Zernio 502"))

      await sync()

      // zc-3 stays "changed", so the next sync goes on to the page behind it
      expect(syncedChats()).toEqual(["zc-4"])
    })

    it("stops at the page limit on the first import", async () => {
      let page = 0
      mocks.listConversations.mockImplementation(async () => pageOf(`new-${(page += 1)}`, "2026-12-29T10:00:00.000Z"))

      await sync()

      expect(askedCursors()).toHaveLength(5)
      expect(syncedChats()).toHaveLength(5)
    })
  })

  it("refreshes only the stored messages after a read, edit or delete event", async () => {
    storedIds = ["z1", "z2"]
    mocks.conversationFindFirst.mockResolvedValue({ id: "conv-1", externalChatId: "zc-1" })
    mocks.listMessages.mockResolvedValue({
      messages: ["z3", "z2", "z1"].map((id) => message(id, "2026-12-29T10:00:00.000Z", "outgoing")),
    })
    mocks.syncZernioMessage
      .mockResolvedValueOnce({ createdIncoming: false, changedMessage: { ids: ["m-2"], deleted: false, read: true } })
      .mockResolvedValueOnce({ createdIncoming: false, changedMessage: { ids: ["m-1"], deleted: true, read: false } })

    await refreshZernioConversationMessages({ workspaceId: "ws-1", channelAccountId: "ca-1", externalChatIds: ["zc-1"] })

    // the same order as the sync, so two transactions on one chat cannot deadlock
    expect(syncedIds()).toEqual(["z1", "z2"])
    expect(mocks.broadcast.mock.calls).toEqual([
      ["ws-1", { type: "message.read", payload: { conversationId: "conv-1", messageIds: ["m-2"] } }],
      [
        "ws-1",
        {
          type: "conversation_updated",
          payload: { conversationId: "conv-1", editedMessages: [], deletedMessageIds: ["m-1"] },
        },
      ],
    ])
  })

  it("treats a chat answered from the phone as read and stops its response deadline", async () => {
    mocks.listMessages.mockResolvedValue({
      messages: [
        message("z2", "2026-12-29T09:59:00.000Z", "outgoing"),
        message("z1", "2026-12-29T09:58:00.000Z"),
      ],
    })

    await sync()

    expect(mocks.resetUnread).toHaveBeenCalledWith(expect.objectContaining({ conversationId: "conv-1" }))
    expect(mocks.conversationUpdateMany).toHaveBeenCalledWith({
      where: { workspaceId: "ws-1", id: "conv-1", slaBreachAt: { lte: new Date("2026-12-29T10:59:00.000Z") } },
      data: { slaStatus: "ok", slaBreachAt: null },
    })
  })
})
