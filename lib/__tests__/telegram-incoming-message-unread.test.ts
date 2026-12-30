import { beforeEach, describe, expect, it, vi } from "vitest"
import { PrismaClientKnownRequestError } from "@prisma/client/runtime/client"

const workspaceFindUnique = vi.fn()
const conversationUpsert = vi.fn()
const conversationUpdate = vi.fn()
const messageCreate = vi.fn()
const messageFindFirst = vi.fn()
const ensureLeadForConversation = vi.fn()
const recordTimelineEvent = vi.fn()
const emitEvent = vi.fn()
const broadcastRealtime = vi.fn()

vi.mock("@/lib/server/db", () => ({
  prisma: {
    workspace: { findUnique: workspaceFindUnique },
    conversation: { upsert: conversationUpsert, update: conversationUpdate },
    message: { create: messageCreate, findFirst: messageFindFirst },
  },
}))

vi.mock("@/lib/server/lead-sources", () => ({ ensureLeadSource: vi.fn() }))
vi.mock("@/lib/server/services/inbox-lead-bridge", () => ({ ensureLeadForConversation }))
vi.mock("@/lib/server/events", () => ({ emitEvent, recordTimelineEvent }))
vi.mock("@/lib/server/realtime", () => ({ broadcastRealtime }))

const baseParams = {
  workspaceId: "ws-1",
  accountId: "account-1",
  chatId: "12345",
  contactId: "contact-1",
  ownerId: "user-1",
  message: {
    message_id: 10,
    date: 1_700_000_000,
    text: "salom",
    chat: { id: 12345 },
  },
}

describe("telegram webhook saveIncomingMessage unread counter", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    workspaceFindUnique.mockResolvedValue({ inboxRoutingMode: "personal" })
    conversationUpsert.mockResolvedValue({ id: "conversation-1" })
    conversationUpdate.mockResolvedValue({ id: "conversation-1" })
    messageCreate.mockResolvedValue({
      id: "message-1",
      externalMessageId: "10",
      text: "salom",
      mediaUrl: null,
      mediaType: null,
    })
  })

  it("increments unread only after the message row is inserted", async () => {
    const { saveIncomingMessage } = await import("@/lib/server/services/telegram/messaging")

    const result = await saveIncomingMessage(baseParams as never)

    expect(result).toEqual({ conversationId: "conversation-1", messageId: "message-1" })
    const upsertArgs = conversationUpsert.mock.calls[0]?.[0]
    expect(upsertArgs.update).not.toHaveProperty("unreadCount")
    expect(upsertArgs.create.unreadCount).toBe(0)
    expect(conversationUpdate).toHaveBeenCalledWith({
      where: { id: "conversation-1" },
      data: expect.objectContaining({ unreadCount: { increment: 1 } }),
    })
    expect(messageCreate.mock.invocationCallOrder[0]).toBeLessThan(
      conversationUpdate.mock.invocationCallOrder[0] ?? 0
    )
  })

  it("does not increment unread or emit events for a duplicate message (P2002)", async () => {
    messageCreate.mockRejectedValueOnce(
      new PrismaClientKnownRequestError("Unique constraint failed", { code: "P2002", clientVersion: "test" })
    )
    messageFindFirst.mockResolvedValueOnce({ id: "message-existing" })
    const { saveIncomingMessage } = await import("@/lib/server/services/telegram/messaging")

    const result = await saveIncomingMessage(baseParams as never)

    expect(result).toEqual({ conversationId: "conversation-1", messageId: "message-existing", duplicate: true })
    expect(conversationUpdate).not.toHaveBeenCalled()
    expect(emitEvent).not.toHaveBeenCalled()
    expect(broadcastRealtime).not.toHaveBeenCalled()
  })

  it("stores bot media as unavailable instead of a download that never finishes", async () => {
    const { saveIncomingMessage } = await import("@/lib/server/services/telegram/messaging")

    await saveIncomingMessage({
      ...baseParams,
      message: { ...baseParams.message, photo: [{ file_id: "bot-file", width: 1, height: 1 }] },
    } as never)

    expect(messageCreate.mock.calls[0]?.[0].data).toMatchObject({ mediaUrl: null, mediaType: "image/jpeg" })
  })

  it("does not increment unread when the insert fails", async () => {
    messageCreate.mockRejectedValueOnce(new Error("db down"))
    const { saveIncomingMessage } = await import("@/lib/server/services/telegram/messaging")

    await expect(saveIncomingMessage(baseParams as never)).rejects.toThrow("db down")
    expect(conversationUpdate).not.toHaveBeenCalled()
  })
})
