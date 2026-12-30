import { PrismaClientKnownRequestError } from "@prisma/client/runtime/client"
import { beforeEach, describe, expect, it, vi } from "vitest"

const { emitEvent, prismaMock } = vi.hoisted(() => ({
  emitEvent: vi.fn(),
  prismaMock: {
    workspace: { findUnique: vi.fn(async () => ({ inboxRoutingMode: "per_user" })) },
    channelAccount: { findUnique: vi.fn() },
    contactIdentity: { findUnique: vi.fn(async (): Promise<{ contactId: string } | null> => null), findFirst: vi.fn(async () => null), create: vi.fn() },
    contact: { create: vi.fn(async () => ({ id: "contact-1" })) },
    lead: { create: vi.fn(async () => ({ id: "lead-1", status: "NEW" })) },
    // Suhbat bosqichi bu test uchun kerak emas — lid undan oldin yaratiladi
    conversation: { findUnique: vi.fn(async () => null), findFirst: vi.fn().mockRejectedValue(new Error("stop")) },
    $transaction: vi.fn(),
  },
}))

vi.mock("@/lib/server/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }))
vi.mock("@/lib/server/db", () => ({ prisma: prismaMock }))
vi.mock("@/lib/server/redis", () => ({ redis: { publish: vi.fn() } }))
vi.mock("@/lib/server/queue", () => ({ telegramMediaQueue: { add: vi.fn() } }))
vi.mock("@/lib/server/events", () => ({ emitEvent, recordTimelineEvent: vi.fn() }))
vi.mock("@/lib/server/realtime", () => ({ broadcastRealtime: vi.fn() }))
vi.mock("@/lib/server/lead-sources", () => ({ ensureLeadSource: vi.fn(async () => ({ id: "source-1" })) }))
vi.mock("@/lib/server/services/inbox-lead-bridge", () => ({ ensureLeadForConversation: vi.fn() }))
vi.mock("@/lib/server/telegram/client/profile-photo", () => ({ downloadProfilePhoto: vi.fn(async () => ({ url: null })) }))
vi.mock("@/lib/server/telegram/redis/publisher", () => ({
  getReadyPublisher: vi.fn(async () => ({ set: vi.fn(async () => "OK"), del: vi.fn() })),
  getPublisher: vi.fn(),
}))

const leadCreated = expect.objectContaining({
  name: "lead.created",
  workspaceId: "ws-1",
  entityType: "lead",
  entityId: "lead-1",
  payload: expect.objectContaining({ leadId: "lead-1", source: "telegram", status: "NEW", contactId: "contact-1" }),
})

describe("lead.created event for new Telegram chats (per_user routing)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    prismaMock.$transaction.mockImplementation(async (fn: (tx: typeof prismaMock) => Promise<unknown>) => fn(prismaMock))
    prismaMock.channelAccount.findUnique.mockResolvedValue({
      id: "acc-1",
      workspaceId: "ws-1",
      userId: "user-1",
      status: "connected",
      credentials: null,
      members: [],
      telegramSession: null,
    })
  })

  it("is emitted by the bot webhook contact creation", async () => {
    const { findOrCreateContact } = await import("@/lib/server/services/telegram/messaging")

    await findOrCreateContact("ws-1", "42", "Ali", undefined, "user-1")

    expect(emitEvent).toHaveBeenCalledWith(leadCreated)
  })

  it("belongs to one contact when the bot gets two first messages at once", async () => {
    const { findOrCreateContact } = await import("@/lib/server/services/telegram/messaging")
    prismaMock.contactIdentity.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ contactId: "contact-0" })
    prismaMock.contactIdentity.create.mockRejectedValueOnce(
      new PrismaClientKnownRequestError("Unique constraint failed", { code: "P2002", clientVersion: "test" })
    )

    await expect(findOrCreateContact("ws-1", "42", "Ali", undefined, "user-1")).resolves.toBe("contact-0")

    // The contact of the late request goes away with its transaction.
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1)
    expect(prismaMock.lead.create).not.toHaveBeenCalled()
    expect(emitEvent).not.toHaveBeenCalled()
  })

  it("is emitted by the user-account receiver", async () => {
    const { handleIncomingTelegramMessage } = await import("@/lib/server/telegram/messaging/receiver")
    const message = { channelAccountId: "acc-1", workspaceId: "ws-1", chatId: "42", fromId: "42", messageId: 1, text: "Salom", firstName: "Ali", timestamp: 1_700_000_000_000 }

    await handleIncomingTelegramMessage(message as never).catch(() => undefined)

    expect(emitEvent).toHaveBeenCalledWith(leadCreated)
  }, 30_000)
})
