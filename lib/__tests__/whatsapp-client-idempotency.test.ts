import { beforeEach, describe, expect, it, vi } from "vitest"
import { PrismaClientKnownRequestError } from "@prisma/client/runtime/client"

const contactIdentityFindUnique = vi.fn()
const contactIdentityFindFirst = vi.fn()
const contactIdentityCreate = vi.fn()
const contactFindFirst = vi.fn()
const contactCreate = vi.fn()
const contactUpdate = vi.fn()
const conversationUpsert = vi.fn()
const conversationUpdate = vi.fn()
const messageCreate = vi.fn()
const messageFindUnique = vi.fn()
const ensureLeadSource = vi.fn()
const recordTimelineEvent = vi.fn()
const emitEvent = vi.fn()
const broadcastToWorkspace = vi.fn()
const invalidateConversationsCache = vi.fn()
const ensureLeadForConversation = vi.fn()

vi.mock("@whiskeysockets/baileys", () => ({
  default: vi.fn(),
  Browsers: {
    ubuntu: vi.fn(() => "Chrome"),
  },
  DisconnectReason: {},
  fetchLatestWaWebVersion: vi.fn(),
  downloadMediaMessage: vi.fn(),
  proto: {
    WebMessageInfo: {
      StubType: {
        CALL_MISSED_VOICE: 1,
        CALL_MISSED_VIDEO: 2,
        CALL_MISSED_GROUP_VOICE: 3,
        CALL_MISSED_GROUP_VIDEO: 4,
      },
    },
  },
}))

vi.mock("@/lib/server/db", () => {
  const client = {
    $executeRaw: vi.fn(async () => 1),
    contactIdentity: {
      findUnique: contactIdentityFindUnique,
      findFirst: contactIdentityFindFirst,
      create: contactIdentityCreate,
    },
    contact: {
      findFirst: contactFindFirst,
      create: contactCreate,
      update: contactUpdate,
    },
    conversation: {
      upsert: conversationUpsert,
      update: conversationUpdate,
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    message: {
      create: messageCreate,
      findUnique: messageFindUnique,
    },
  }
  return {
    prisma: {
      ...client,
      // Interaktiv tranzaksiya: callback bir xil mock client bilan bajariladi.
      $transaction: vi.fn(async (fn: (tx: typeof client) => Promise<unknown>) => fn(client)),
    },
  }
})

vi.mock("@/lib/server/queue", () => ({ createQueue: () => ({ add: vi.fn() }) }))

vi.mock("@/lib/server/lead-sources", () => ({
  ensureLeadSource,
}))

vi.mock("@/lib/server/events", () => ({
  recordTimelineEvent,
  emitEvent,
}))

vi.mock("@/lib/server/realtime", () => ({
  broadcastToWorkspace,
}))

vi.mock("@/lib/server/cache/workspace-cache", () => ({
  invalidateConversationsCache,
}))

vi.mock("@/lib/server/logger", () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}))

vi.mock("@/lib/server/monitoring/activity-alerts", () => ({
  notifyIntegrationActivity: vi.fn(),
}))

vi.mock("@/lib/server/whatsapp-auth-state", () => ({
  getPrismaAuthState: vi.fn(),
}))

vi.mock("@/lib/server/media-storage", () => ({
  uploadMediaBufferToR2: vi.fn(),
}))

vi.mock("@/lib/server/inbox/read-state", () => ({
  markOutboundMessagesRead: vi.fn(),
  resetConversationUnreadCount: vi.fn(),
  resetConversationUnreadCountByConversationId: vi.fn(),
}))

vi.mock("@/lib/server/services/inbox-lead-bridge", () => ({
  ensureLeadForConversation,
}))

function duplicateError(): PrismaClientKnownRequestError {
  return new PrismaClientKnownRequestError("Unique constraint failed", {
    code: "P2002",
    clientVersion: "test",
  })
}

function incomingInput() {
  return {
    workspaceId: "ws-1",
    channelAccountId: "channel-1",
    senderJid: "998901234567@s.whatsapp.net",
    senderName: "Ali",
    text: "Salom",
    externalMessageId: "wamid-1",
    messageAt: new Date("2026-05-15T12:00:00.000Z"),
    avatarUrl: null,
  }
}

describe("WhatsApp client idempotency", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    contactIdentityFindUnique.mockResolvedValue({
      contactId: "contact-1",
      contact: { id: "contact-1", avatarUrl: null },
    })
    contactIdentityFindFirst.mockResolvedValue(null)
    contactIdentityCreate.mockResolvedValue({
      contactId: "contact-1",
      contact: { id: "contact-1", avatarUrl: null },
    })
    contactFindFirst.mockResolvedValue(null)
    contactCreate.mockResolvedValue({ id: "contact-1", avatarUrl: null })
    contactUpdate.mockResolvedValue({ id: "contact-1" })
    conversationUpsert.mockResolvedValue({ id: "conversation-1" })
    conversationUpdate.mockResolvedValue({ id: "conversation-1" })
    ensureLeadSource.mockResolvedValue({ id: "lead-source-1" })
    invalidateConversationsCache.mockResolvedValue(undefined)
    messageCreate.mockResolvedValue({
      id: "message-1",
      externalMessageId: "wamid-1",
      text: "Salom",
      mediaUrl: null,
      mediaType: null,
      direction: "in",
      createdAt: new Date("2026-05-15T12:00:00.000Z"),
      callType: null,
      callDurationSeconds: null,
    })
    messageFindUnique.mockResolvedValue({
      id: "message-1",
      externalMessageId: "wamid-1",
      text: "Salom",
      mediaUrl: null,
      mediaType: null,
      direction: "in",
      createdAt: new Date("2026-05-15T12:00:00.000Z"),
      callType: null,
      callDurationSeconds: null,
    })
  })

  it("does not replay side effects for duplicate inbound messages", async () => {
    messageCreate.mockRejectedValueOnce(duplicateError())

    const { simulateIncomingWhatsAppWebMessage } = await import("@/lib/server/whatsapp-client")

    const result = await simulateIncomingWhatsAppWebMessage(incomingInput())

    expect(result.deduped).toBe(true)
    expect(conversationUpdate).not.toHaveBeenCalled()
    expect(ensureLeadForConversation).not.toHaveBeenCalled()
    expect(recordTimelineEvent).not.toHaveBeenCalled()
    expect(emitEvent).not.toHaveBeenCalled()
    expect(broadcastToWorkspace).not.toHaveBeenCalled()
    expect(invalidateConversationsCache).not.toHaveBeenCalled()
  })

  it("reuses an existing contact when contact creation races on phone", async () => {
    contactIdentityFindUnique.mockResolvedValue(null)
    contactFindFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({
      id: "contact-existing",
      avatarUrl: null,
    })
    contactCreate.mockRejectedValueOnce(duplicateError())
    contactIdentityCreate.mockResolvedValueOnce({
      contactId: "contact-existing",
      contact: { id: "contact-existing", avatarUrl: null },
    })

    const { simulateIncomingWhatsAppWebMessage } = await import("@/lib/server/whatsapp-client")

    const result = await simulateIncomingWhatsAppWebMessage(incomingInput())

    expect(result.contactId).toBe("contact-existing")
    expect(contactIdentityCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          contactId: "contact-existing",
          externalId: "998901234567@s.whatsapp.net",
          phone: "+998901234567",
        }),
      })
    )
    expect(conversationUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          unreadCount: { increment: 1 },
          archivedAt: null,
          deletedAt: null,
          slaStatus: "ok",
          slaBreachAt: new Date(incomingInput().messageAt.getTime() + 3_600_000),
        }),
      })
    )
    expect(ensureLeadForConversation).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      conversationId: "conversation-1",
      contactId: "contact-existing",
      provider: "whatsapp",
      providerLabel: "WhatsApp",
    })
  })

  it("attaches the chat to the CRM contact saved with a + phone instead of creating a duplicate", async () => {
    contactIdentityFindUnique.mockResolvedValue(null)
    contactFindFirst.mockImplementation(async ({ where }) =>
      where.phone.in.includes("+998901234567") ? { id: "contact-crm", avatarUrl: null } : null
    )

    const { simulateIncomingWhatsAppWebMessage } = await import("@/lib/server/whatsapp-client")

    const result = await simulateIncomingWhatsAppWebMessage(incomingInput())

    expect(result.contactId).toBe("contact-crm")
    expect(contactCreate).not.toHaveBeenCalled()
  })

  it("does not match by phone and stores none for a LID chat without a known number", async () => {
    contactIdentityFindUnique.mockResolvedValue(null)

    const { simulateIncomingWhatsAppWebMessage } = await import("@/lib/server/whatsapp-client")

    await simulateIncomingWhatsAppWebMessage({ ...incomingInput(), senderJid: "78023030218781@lid" })

    expect(contactFindFirst).not.toHaveBeenCalled()
    expect(contactCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ phone: null }) })
    )
  })
})
