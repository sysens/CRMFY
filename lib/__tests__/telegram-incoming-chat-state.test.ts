import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => {
  const chat = { id: "chat-1", contactId: "contact-1" }
  return {
    chat,
    queueAdd: vi.fn(),
    resetUnread: vi.fn(),
    applyEarlierRead: vi.fn(),
    emitEvent: vi.fn(),
    broadcast: vi.fn(async () => {}),
    downloadPhoto: vi.fn(),
    prisma: {
      workspace: { findUnique: vi.fn(async () => ({ inboxRoutingMode: "per_user" })) },
      channelAccount: { findUnique: vi.fn() },
      contactIdentity: { findUnique: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
      contact: { findUnique: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
      lead: { findFirst: vi.fn(), create: vi.fn(async () => ({ id: "lead-1", status: "NEW" })) },
      conversation: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
      message: { findUnique: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
      $transaction: vi.fn(async (steps: Promise<unknown>[]) => Promise.all(steps)),
    },
  }
})

vi.mock("@/lib/server/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }))
vi.mock("@/lib/server/db", () => ({ prisma: mocks.prisma }))
vi.mock("@/lib/server/redis", () => ({ redis: {} }))
vi.mock("@/lib/server/queue", () => ({ telegramMediaQueue: { add: mocks.queueAdd } }))
vi.mock("@/lib/server/events", () => ({ emitEvent: mocks.emitEvent, recordTimelineEvent: vi.fn() }))
vi.mock("@/lib/server/realtime", () => ({ broadcastRealtime: mocks.broadcast }))
vi.mock("@/lib/server/cache/workspace-cache", () => ({ invalidateConversationsCache: vi.fn(async () => {}) }))
vi.mock("@/lib/server/inbox/read-state", () => ({ resetConversationUnreadCountByConversationId: mocks.resetUnread }))
vi.mock("@/lib/server/telegram/messaging/inbox-read", () => ({ applyEarlierInboxRead: mocks.applyEarlierRead }))
vi.mock("@/lib/server/lead-sources", () => ({ ensureLeadSource: vi.fn(async () => ({ id: "source-1" })) }))
vi.mock("@/lib/server/services/inbox-lead-bridge", () => ({ ensureLeadForConversation: vi.fn() }))
vi.mock("@/lib/server/telegram/client/profile-photo", () => ({ downloadProfilePhoto: mocks.downloadPhoto }))
vi.mock("@/lib/server/telegram/redis/publisher", () => ({ getReadyPublisher: async () => null, getPublisher: vi.fn() }))

const { prisma, chat } = mocks

async function receive(message: Record<string, unknown>) {
  const { handleIncomingTelegramMessage } = await import("@/lib/server/telegram/messaging/receiver")
  await handleIncomingTelegramMessage({
    channelAccountId: "acc-1",
    workspaceId: "ws-1",
    chatId: "42",
    fromId: "42",
    messageId: 7,
    text: "salom",
    firstName: "Ali",
    isOutgoing: false,
    timestamp: 1_760_000_000_000,
    ...message,
  } as never)
}

describe("telegram message and the state of its chat", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    prisma.channelAccount.findUnique.mockResolvedValue({
      id: "acc-1", workspaceId: "ws-1", userId: "user-1", status: "active", credentials: { id: "1" }, members: [], telegramSession: null,
    })
    prisma.conversation.findUnique.mockResolvedValue(chat)
    prisma.message.findUnique.mockResolvedValue(null)
    prisma.message.findFirst.mockResolvedValue(null)
    prisma.message.create.mockResolvedValue({ id: "row-1", externalMessageId: "7", text: "salom" })
    prisma.contactIdentity.findUnique.mockResolvedValue({ id: "identity-1", contactId: "contact-1", firstName: "Ali" })
    prisma.contactIdentity.findFirst.mockResolvedValue(null)
    prisma.contact.findUnique.mockResolvedValue({ name: "Ali", avatarUrl: null, phone: null, email: null, deletedAt: null })
    prisma.contact.findFirst.mockResolvedValue(null)
    prisma.contact.updateMany.mockResolvedValue({ count: 1 })
    mocks.downloadPhoto.mockResolvedValue({ url: undefined })
    prisma.lead.findFirst.mockResolvedValue(null)
  })

  it.each([false, true])("leaves the chat alone when a saved message is replayed (outgoing: %s)", async (isOutgoing) => {
    prisma.message.findUnique.mockResolvedValue({ id: "row-1" })

    await receive({ isOutgoing })

    expect(prisma.conversation.update).not.toHaveBeenCalled()
    expect(prisma.conversation.updateMany).not.toHaveBeenCalled()
    expect(prisma.message.create).not.toHaveBeenCalled()
    expect(mocks.resetUnread).not.toHaveBeenCalled()
  }, 30_000)

  it("saves messages without waiting for a slow profile picture and shows it when it comes", async () => {
    let pictureArrives = (_photo: { url: string }) => {}
    mocks.downloadPhoto.mockReturnValue(new Promise((resolve) => { pictureArrives = resolve }))

    await receive({})
    await receive({ messageId: 8 })

    expect(prisma.message.create).toHaveBeenCalledTimes(2)
    expect(prisma.contact.updateMany).not.toHaveBeenCalled()

    pictureArrives({ url: "https://cdn.test/ali.jpg" })
    await vi.waitFor(() =>
      expect(mocks.broadcast).toHaveBeenCalledWith("ws-1", {
        type: "conversation_updated",
        payload: { conversationId: "chat-1", contactId: "contact-1" },
      })
    )
    expect(mocks.downloadPhoto).toHaveBeenCalledTimes(1)
    expect(prisma.contact.updateMany).toHaveBeenCalledWith({
      where: { id: "contact-1", workspaceId: "ws-1", avatarUrl: null },
      data: { avatarUrl: "https://cdn.test/ali.jpg" },
    })
  }, 30_000)

  it("checks after saving whether the message was already read in Telegram", async () => {
    await receive({})
    await receive({ messageId: 8, isOutgoing: true })

    expect(mocks.applyEarlierRead.mock.calls).toEqual([[{ workspaceId: "ws-1", channelAccountId: "acc-1", chatId: "42" }, 7]])
  }, 30_000)

  it("does not ask Telegram for a picture that the contact already has", async () => {
    prisma.contact.findUnique.mockResolvedValue({ name: "Ali", avatarUrl: "https://cdn.test/old.jpg", phone: null, deletedAt: null })

    await receive({})

    expect(mocks.downloadPhoto).not.toHaveBeenCalled()
  }, 30_000)

  it("ignores the operator's Saved Messages", async () => {
    await receive({ chatId: "1", fromId: "1", isOutgoing: true })

    expect(prisma.conversation.findUnique).not.toHaveBeenCalled()
    expect(prisma.message.create).not.toHaveBeenCalled()
  }, 30_000)

  it("returns a hidden chat to the inbox and archives the file when the operator writes from the phone", async () => {
    await receive({ isOutgoing: true, media: true, mediaInfo: { fileId: "f-1", mimeType: "image/jpeg" } })

    expect(prisma.conversation.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "chat-1" }, data: { archivedAt: null, deletedAt: null } })
    )
    expect(mocks.queueAdd).toHaveBeenCalledWith("process-media", expect.objectContaining({ messageId: "row-1", fileId: "f-1" }))
    expect(mocks.resetUnread).toHaveBeenCalledTimes(1)
  }, 30_000)

  it.each([
    ["stops the response deadline when the operator answers from the phone", null, 1],
    ["leaves the deadline to the CRM when the message was sent from the CRM", { id: "crm-row" }, 0],
  ])("%s", async (_name, crmRow, stops) => {
    prisma.message.findFirst.mockImplementation(async ({ where }: { where: { direction: string } }) =>
      where.direction === "out" ? crmRow : null
    )

    await receive({ isOutgoing: true })

    const deadlineUpdates = prisma.conversation.updateMany.mock.calls.filter(([args]) => "slaBreachAt" in args.data)
    expect(deadlineUpdates).toHaveLength(stops)
    if (stops) {
      expect(deadlineUpdates[0][0]).toMatchObject({
        where: { id: "chat-1", workspaceId: "ws-1" },
        data: { slaStatus: "ok", slaBreachAt: null },
      })
    }
  }, 30_000)

  it("keeps the unread mark when the customer wrote after a phone message that is saved late", async () => {
    prisma.message.findFirst.mockImplementation(async ({ where }: { where: { direction: string } }) =>
      where.direction === "in" ? { id: "newer" } : null
    )

    await receive({ isOutgoing: true })

    expect(prisma.message.create).toHaveBeenCalled()
    expect(mocks.resetUnread).not.toHaveBeenCalled()
  }, 30_000)

  it("links a new Telegram chat to the CRM contact that has the same phone with a plus sign", async () => {
    prisma.conversation.findUnique.mockResolvedValue(null)
    prisma.contactIdentity.findUnique.mockResolvedValue(null)
    prisma.contact.findFirst.mockImplementation(async ({ where }: { where: { phone: { in: string[] } } }) =>
      where.phone.in.includes("+998901234567") ? { id: "crm-contact" } : null
    )
    prisma.contactIdentity.create.mockRejectedValue(new Error("stop"))

    await expect(receive({ phone: "998901234567" })).rejects.toThrow("stop")

    expect(prisma.contact.create).not.toHaveBeenCalled()
    expect(prisma.contactIdentity.create.mock.calls[0]?.[0].data).toMatchObject({
      contactId: "crm-contact",
      phone: "+998901234567",
    })
  }, 30_000)

  describe("when the contact is in the trash", () => {
    beforeEach(() => {
      prisma.contact.findUnique.mockResolvedValue({
        name: "Ali", avatarUrl: null, phone: "+998901234567", email: null, deletedAt: new Date(),
      })
    })

    it.each([false, true])("restores it and creates a lead (outgoing: %s)", async (isOutgoing) => {
      await receive({ isOutgoing })

      expect(prisma.contact.update).toHaveBeenCalledWith({ where: { id: "contact-1" }, data: { deletedAt: null } })
      expect(prisma.lead.create).toHaveBeenCalledTimes(1)
      expect(mocks.emitEvent).toHaveBeenCalledWith(expect.objectContaining({ name: "lead.created" }))
    }, 30_000)

    it.each([false, true])("moves the chat to the live contact that has the same phone (outgoing: %s)", async (isOutgoing) => {
      prisma.contact.findFirst.mockResolvedValue({ id: "live-contact" })

      await receive({ isOutgoing })

      expect(prisma.contact.update).not.toHaveBeenCalled()
      expect(prisma.contactIdentity.update).toHaveBeenCalledWith({
        where: { id: "identity-1" },
        data: { contactId: "live-contact" },
      })
      expect(prisma.conversation.update.mock.calls[0]?.[0].data).toMatchObject({ contactId: "live-contact" })
    }, 30_000)

    it.each([false, true])("stays there during a history sync (outgoing: %s)", async (isOutgoing) => {
      await receive({ isHistory: true, isOutgoing })

      expect(prisma.contact.update).not.toHaveBeenCalled()
      expect(prisma.lead.create).not.toHaveBeenCalled()
    }, 30_000)
  })
})
