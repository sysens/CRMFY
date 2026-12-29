import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  messageFindFirst: vi.fn(),
  messageUpdate: vi.fn(),
  messageUpdateMany: vi.fn(),
  conversationUpdateMany: vi.fn(),
  redisSet: vi.fn(),
  redisGet: vi.fn(),
  redisDel: vi.fn(),
  redisEval: vi.fn(),
  sendTelegramMessage: vi.fn(),
  emitEvent: vi.fn(),
  recordTimelineEvent: vi.fn(),
  broadcastRealtime: vi.fn(),
}))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    message: {
      findFirst: mocks.messageFindFirst,
      update: mocks.messageUpdate,
      updateMany: mocks.messageUpdateMany,
    },
    conversation: {
      updateMany: mocks.conversationUpdateMany,
    },
  },
}))

vi.mock("@/lib/server/redis", () => ({
  redis: {
    set: mocks.redisSet,
    get: mocks.redisGet,
    del: mocks.redisDel,
    eval: mocks.redisEval,
  },
}))

vi.mock("@/lib/server/logger", () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))

vi.mock("@/lib/server/events", () => ({
  emitEvent: mocks.emitEvent,
  recordTimelineEvent: mocks.recordTimelineEvent,
}))

vi.mock("@/lib/server/realtime", () => ({
  broadcastRealtime: mocks.broadcastRealtime,
}))

vi.mock("@/lib/server/queue", () => ({
  createQueue: () => ({ add: vi.fn() }),
}))

vi.mock("@/lib/server/telegram", () => ({
  sendTelegramMessage: mocks.sendTelegramMessage,
}))

vi.mock("@/lib/server/whatsapp-client", () => ({
  createWhatsAppClient: vi.fn(),
  getConnectedClient: vi.fn(),
  sendWhatsAppMessage: vi.fn(),
  waitForWhatsAppClientConnected: vi.fn(),
}))

vi.mock("@/lib/server/whatsapp-service", () => ({
  isWhatsAppServiceConfigured: () => false,
  sendWhatsAppMessageViaService: vi.fn(),
}))

vi.mock("@/lib/server/whatsapp-accounts", () => ({
  getWhatsAppCloudPhoneNumberId: () => null,
}))

vi.mock("@/lib/server/crypto", () => ({
  decryptSecret: (value: string) => value,
}))

vi.mock("@/lib/server/httpsms-client", () => ({
  sendHttpsmsMessage: vi.fn(),
}))

vi.mock("@/lib/server/zernio-inbox-actions", () => ({
  isZernioInboxAccount: () => false,
  sendZernioConversationMessage: vi.fn(),
}))

const job = { workspaceId: "ws-1", conversationId: "conv-1", messageId: "msg-1" }

function buildMessage(overrides: { status?: string; accountStatus?: string } = {}) {
  return {
    id: "msg-1",
    workspaceId: "ws-1",
    conversationId: "conv-1",
    text: "salom",
    mediaUrl: null,
    mediaType: null,
    status: overrides.status ?? "pending",
    createdAt: new Date("2026-10-01T10:00:00.000Z"),
    conversation: {
      id: "conv-1",
      externalChatId: "chat-1",
      channelAccount: {
        id: "acc-1",
        provider: "telegram",
        status: overrides.accountStatus ?? "connected",
        credentials: null,
        externalId: null,
        accessTokenEncrypted: "",
      },
    },
  }
}

function context(attempt: number, maxAttempts = 3) {
  return {
    jobId: "job-1",
    attempt,
    maxAttempts,
    isFinalAttempt: attempt >= maxAttempts,
    isStepCompleted: () => false,
    markStepCompleted: () => {},
  }
}

describe("processOutboundMessage retries", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.redisSet.mockResolvedValue("OK")
    mocks.redisGet.mockResolvedValue(null)
    mocks.redisDel.mockResolvedValue(1)
    mocks.redisEval.mockResolvedValue(1)
    mocks.messageUpdate.mockResolvedValue({})
    mocks.messageUpdateMany.mockResolvedValue({ count: 1 })
    mocks.conversationUpdateMany.mockResolvedValue({ count: 1 })
    mocks.broadcastRealtime.mockResolvedValue(undefined)
    mocks.emitEvent.mockResolvedValue(undefined)
    mocks.recordTimelineEvent.mockResolvedValue(undefined)
  })

  it("keeps the message pending and rethrows on a transient failure before the last attempt", async () => {
    mocks.messageFindFirst.mockResolvedValue(buildMessage())
    mocks.sendTelegramMessage.mockRejectedValue(new Error("network down"))

    const { processOutboundMessage } = await import("@/lib/server/outbound")
    await expect(processOutboundMessage(job, context(1))).rejects.toThrow("network down")

    expect(mocks.messageUpdateMany).not.toHaveBeenCalled()
    expect(mocks.messageUpdate).not.toHaveBeenCalled()
  })

  it("marks the message failed on the final attempt", async () => {
    mocks.messageFindFirst.mockResolvedValue(buildMessage())
    mocks.sendTelegramMessage.mockRejectedValue(new Error("network down"))

    const { processOutboundMessage } = await import("@/lib/server/outbound")
    await expect(processOutboundMessage(job, context(3))).rejects.toThrow("network down")

    expect(mocks.messageUpdateMany).toHaveBeenCalledWith({
      where: { id: "msg-1", workspaceId: "ws-1", status: "pending" },
      data: { status: "failed" },
    })
  })

  it("fails a disconnected account permanently without retrying", async () => {
    mocks.messageFindFirst.mockResolvedValue(buildMessage({ accountStatus: "disconnected" }))

    const { processOutboundMessage } = await import("@/lib/server/outbound")
    await expect(processOutboundMessage(job, context(1))).resolves.toBeUndefined()

    expect(mocks.sendTelegramMessage).not.toHaveBeenCalled()
    expect(mocks.messageUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: "failed" } })
    )
  })

  it("marks sent, records a sent marker and only advances lastMessageAt", async () => {
    mocks.messageFindFirst.mockResolvedValue(buildMessage())
    mocks.sendTelegramMessage.mockResolvedValue({ id: "local-1", externalMessageId: "777" })

    const { processOutboundMessage } = await import("@/lib/server/outbound")
    await processOutboundMessage(job, context(1))

    expect(mocks.redisSet).toHaveBeenCalledWith(
      "outbound:sent:msg-1",
      JSON.stringify({ externalMessageId: "777" }),
      expect.objectContaining({ ex: expect.any(Number) })
    )
    expect(mocks.messageUpdate).toHaveBeenCalledWith({
      where: { id: "msg-1" },
      data: { status: "sent", externalMessageId: "777" },
    })
    expect(mocks.conversationUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: "conv-1",
          OR: [{ lastMessageAt: null }, { lastMessageAt: { lt: new Date("2026-10-01T10:00:00.000Z") } }],
        }),
      })
    )
    expect(mocks.messageUpdateMany).not.toHaveBeenCalled()
  })

  it("reconciles a P2002 on externalMessageId (echo row exists) as sent", async () => {
    mocks.messageFindFirst.mockResolvedValue(buildMessage())
    mocks.sendTelegramMessage.mockResolvedValue({ id: "local-1", externalMessageId: "777" })
    mocks.messageUpdate
      .mockRejectedValueOnce(Object.assign(new Error("Unique constraint failed"), { code: "P2002" }))
      .mockResolvedValueOnce({})

    const { processOutboundMessage } = await import("@/lib/server/outbound")
    await processOutboundMessage(job, context(1))

    expect(mocks.messageUpdate).toHaveBeenLastCalledWith({
      where: { id: "msg-1" },
      data: { status: "sent" },
    })
    expect(mocks.messageUpdateMany).not.toHaveBeenCalled()
  })

  it("never re-sends when a previous attempt already delivered the message", async () => {
    mocks.messageFindFirst.mockResolvedValue(buildMessage())
    mocks.redisGet.mockResolvedValue({ externalMessageId: "777" })

    const { processOutboundMessage } = await import("@/lib/server/outbound")
    await processOutboundMessage(job, context(2))

    expect(mocks.sendTelegramMessage).not.toHaveBeenCalled()
    expect(mocks.messageUpdate).toHaveBeenCalledWith({
      where: { id: "msg-1" },
      data: { status: "sent", externalMessageId: "777" },
    })
  })

  it("acquires the lock before reading the message status", async () => {
    mocks.redisSet.mockResolvedValueOnce(null)

    const { processOutboundMessage } = await import("@/lib/server/outbound")
    await expect(processOutboundMessage(job, context(1))).rejects.toThrow("outbound_message_already_processing")

    expect(mocks.messageFindFirst).not.toHaveBeenCalled()
  })
})
