import { beforeEach, describe, expect, it, vi } from "vitest"

const OLD = new Date("2026-01-01T10:00:00Z")
const NEW = new Date("2026-01-01T10:05:00Z")

/** Just enough of the database: one chat, its messages and an all-or-nothing transaction. */
const db = vi.hoisted(() => ({
  messages: [] as string[],
  chat: { unreadCount: 0, lastMessageAt: null as Date | null },
  failChatUpdate: false,
}))

vi.mock("@/lib/server/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))
vi.mock("@/lib/server/redis", () => ({ redis: {} }))
vi.mock("@/lib/server/queue", () => ({ telegramMediaQueue: { add: vi.fn() } }))
vi.mock("@/lib/server/events", () => ({ emitEvent: vi.fn(), recordTimelineEvent: vi.fn() }))
vi.mock("@/lib/server/realtime", () => ({ broadcastRealtime: vi.fn(async () => {}) }))
vi.mock("@/lib/server/cache/workspace-cache", () => ({ invalidateConversationsCache: vi.fn(async () => {}) }))
vi.mock("@/lib/server/lead-sources", () => ({ ensureLeadSource: vi.fn() }))
vi.mock("@/lib/server/services/inbox-lead-bridge", () => ({ ensureLeadForConversation: vi.fn() }))
vi.mock("@/lib/server/telegram/client/profile-photo", () => ({ downloadProfilePhoto: async () => ({ url: null }) }))
vi.mock("@/lib/server/telegram/redis/publisher", () => ({
  getReadyPublisher: async () => null,
  getPublisher: vi.fn(),
}))
vi.mock("@/lib/server/db", async () => {
  const { PrismaClientKnownRequestError } = await import("@prisma/client/runtime/client")
  type Step = () => unknown
  // Outside a transaction a query runs when it is awaited, inside one when the transaction reaches it.
  const query = (run: Step) => ({ run, then: (ok: (value: unknown) => unknown, fail: (error: unknown) => unknown) => Promise.resolve().then(run).then(ok, fail) })

  return {
    prisma: {
      workspace: { findUnique: async () => ({ inboxRoutingMode: "per_user" }) },
      channelAccount: {
        findUnique: async () => ({
          id: "acc-1", workspaceId: "ws-1", userId: "user-1", status: "active", credentials: null, members: [], telegramSession: null,
        }),
      },
      contactIdentity: { findUnique: async () => ({ id: "identity-1", contactId: "contact-1" }), update: vi.fn() },
      contact: { findUnique: async () => ({ name: "Ali", avatarUrl: null, phone: null }), update: vi.fn() },
      conversation: {
        findUnique: async () => ({ id: "chat-1" }),
        update: ({ data }: { data: { unreadCount?: { increment: number }; lastMessageAt?: Date } }) =>
          query(() => {
            if (data.unreadCount && db.failChatUpdate) throw new Error("database is down")
            db.chat.unreadCount += data.unreadCount?.increment ?? 0
            db.chat.lastMessageAt = data.lastMessageAt ?? db.chat.lastMessageAt
            return { id: "chat-1" }
          }),
        updateMany: ({ where, data }: { where: { OR: [unknown, { lastMessageAt: { lt: Date } }] }; data: { lastMessageAt: Date } }) =>
          query(() => {
            if (!db.chat.lastMessageAt || db.chat.lastMessageAt < where.OR[1].lastMessageAt.lt) {
              db.chat.lastMessageAt = data.lastMessageAt
            }
            return { count: 1 }
          }),
      },
      message: {
        findUnique: async ({ where }: { where: { workspaceId_conversationId_externalMessageId: { externalMessageId: string } } }) =>
          db.messages.includes(where.workspaceId_conversationId_externalMessageId.externalMessageId) ? { id: "row" } : null,
        create: ({ data }: { data: { externalMessageId: string } }) =>
          query(() => {
            if (db.messages.includes(data.externalMessageId)) {
              throw new PrismaClientKnownRequestError("duplicate", { code: "P2002", clientVersion: "test" })
            }
            db.messages.push(data.externalMessageId)
            return { id: `row-${data.externalMessageId}`, ...data }
          }),
      },
      $transaction: async (steps: { run: Step }[]) => {
        const before = { messages: [...db.messages], chat: { ...db.chat } }
        try {
          return steps.map((step) => step.run())
        } catch (error) {
          Object.assign(db, before)
          throw error
        }
      },
    },
  }
})

async function save(messageId: number, sentAt: Date) {
  const { handleIncomingTelegramMessage } = await import("@/lib/server/telegram/messaging/receiver")
  await handleIncomingTelegramMessage({
    channelAccountId: "acc-1",
    workspaceId: "ws-1",
    chatId: "42",
    fromId: "42",
    isOutgoing: false,
    messageId,
    text: "salom",
    firstName: "Ali",
    timestamp: sentAt.getTime(),
  } as never)
}

describe("saving an incoming telegram message again", () => {
  beforeEach(() => {
    db.messages = []
    db.chat = { unreadCount: 0, lastMessageAt: null }
    db.failChatUpdate = false
  })

  it("counts a message as unread when its first save failed halfway", async () => {
    db.failChatUpdate = true
    await expect(save(1, OLD)).rejects.toThrow("database is down")

    db.failChatUpdate = false
    await save(1, OLD)
    await save(1, OLD)

    expect(db.messages).toEqual(["1"])
    expect(db.chat).toEqual({ unreadCount: 1, lastMessageAt: OLD })
  }, 30_000)

  it("does not move the chat's time back when an older message is saved late", async () => {
    await save(2, NEW)
    await save(1, OLD)

    expect(db.messages).toEqual(["2", "1"])
    expect(db.chat).toEqual({ unreadCount: 2, lastMessageAt: NEW })
  }, 30_000)
})
