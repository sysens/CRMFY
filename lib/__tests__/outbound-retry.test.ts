import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  messageFindFirst: vi.fn(),
  messageCount: vi.fn(),
  queueAdd: vi.fn(),
  queue: {} as { onAbandoned?: (data: Record<string, string>) => Promise<void> },
  getWhatsAppClient: vi.fn(),
  sendWhatsAppMessage: vi.fn(),
  isWhatsAppServiceConfigured: vi.fn(() => false),
  sendWhatsAppMessageViaService: vi.fn(),
  messageUpdate: vi.fn(),
  messageUpdateMany: vi.fn(),
  messageDeleteMany: vi.fn(),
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
      count: mocks.messageCount,
      update: mocks.messageUpdate,
      updateMany: mocks.messageUpdateMany,
      deleteMany: mocks.messageDeleteMany,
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
  createQueue: (_name: string, options: typeof mocks.queue) => {
    Object.assign(mocks.queue, options)
    return { add: mocks.queueAdd }
  },
  JobDeferredError: class JobDeferredError extends Error {
    constructor(
      reason: string,
      readonly delayMs: number
    ) {
      super(reason)
      this.name = "JobDeferredError"
    }
  },
}))

vi.mock("@/lib/server/telegram", () => ({
  sendTelegramMessage: mocks.sendTelegramMessage,
}))

vi.mock("@/lib/server/whatsapp-client", () => ({
  createWhatsAppClient: vi.fn(),
  getConnectedClient: mocks.getWhatsAppClient,
  sendWhatsAppMessage: mocks.sendWhatsAppMessage,
  waitForWhatsAppClientConnected: vi.fn(),
}))

vi.mock("@/lib/server/whatsapp-service", () => ({
  isWhatsAppServiceConfigured: mocks.isWhatsAppServiceConfigured,
  sendWhatsAppMessageViaService: mocks.sendWhatsAppMessageViaService,
}))

vi.mock("@/lib/server/whatsapp-accounts", () => ({
  WHATSAPP_CLOUD_GRAPH_VERSION: "v26.0",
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
    markStepCompleted: async () => {},
  }
}

describe("processOutboundMessage retries", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.redisSet.mockResolvedValue("OK")
    mocks.redisGet.mockResolvedValue(null)
    mocks.redisDel.mockResolvedValue(1)
    mocks.redisEval.mockResolvedValue(1)
    mocks.messageCount.mockResolvedValue(0)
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

  it.each([
    ["the provider is unreachable", Object.assign(new Error("fetch failed"), { cause: { code: "ECONNREFUSED" } })],
    ["the WhatsApp client is offline", Object.assign(new Error("WhatsApp service error"), { status: 503 })],
    ["the provider rate limits", Object.assign(new Error("slow down"), { status: 429 })],
  ])("keeps retrying after the third attempt while %s", async (_case, error) => {
    mocks.messageFindFirst.mockResolvedValue(buildMessage())
    mocks.sendTelegramMessage.mockRejectedValue(error)

    const { processOutboundMessage } = await import("@/lib/server/outbound")
    await expect(processOutboundMessage(job, context(7, 8))).rejects.toBe(error)

    expect(mocks.messageUpdateMany).not.toHaveBeenCalled()
  })

  it("stops after three attempts when the message may have been delivered", async () => {
    mocks.messageFindFirst.mockResolvedValue(buildMessage())
    mocks.sendTelegramMessage.mockRejectedValue(new Error("timed out"))

    const { processOutboundMessage } = await import("@/lib/server/outbound")
    await expect(processOutboundMessage(job, context(2, 8))).rejects.toThrow("timed out")
    expect(mocks.messageUpdateMany).not.toHaveBeenCalled()

    await expect(processOutboundMessage(job, context(3, 8))).resolves.toBeUndefined()
    expect(mocks.messageUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: "failed" } })
    )
  })

  it("waits for an older pending message of the same chat", async () => {
    mocks.messageFindFirst.mockResolvedValue(buildMessage())
    mocks.messageCount.mockResolvedValue(1)

    const { processOutboundMessage } = await import("@/lib/server/outbound")
    await expect(processOutboundMessage(job, context(8, 8))).rejects.toMatchObject({
      name: "JobDeferredError",
      delayMs: 5_000,
    })

    expect(mocks.sendTelegramMessage).not.toHaveBeenCalled()
    expect(mocks.messageUpdateMany).not.toHaveBeenCalled()
    expect(mocks.messageCount).toHaveBeenCalledWith({
      where: expect.objectContaining({
        workspaceId: "ws-1",
        conversationId: "conv-1",
        direction: "out",
        status: "pending",
        createdAt: { gte: expect.any(Date) },
        OR: [
          { createdAt: { lt: new Date("2026-10-01T10:00:00.000Z") } },
          { createdAt: new Date("2026-10-01T10:00:00.000Z"), id: { lt: "msg-1" } },
        ],
      }),
    })
  })

  it("rechecks sooner when the message was written a moment ago", async () => {
    mocks.messageFindFirst.mockResolvedValue({ ...buildMessage(), createdAt: new Date() })
    mocks.messageCount.mockResolvedValue(1)

    const { processOutboundMessage } = await import("@/lib/server/outbound")
    await expect(processOutboundMessage(job, context(1))).rejects.toMatchObject({
      name: "JobDeferredError",
      delayMs: 1_000,
    })
  })

  it("does not send again after the WhatsApp service stopped answering", async () => {
    const message = buildMessage()
    message.conversation.channelAccount.provider = "whatsapp"
    mocks.messageFindFirst.mockResolvedValue(message)
    mocks.isWhatsAppServiceConfigured.mockReturnValueOnce(true)
    mocks.sendWhatsAppMessageViaService.mockRejectedValueOnce(new DOMException("timed out", "TimeoutError"))

    const { processOutboundMessage } = await import("@/lib/server/outbound")
    await processOutboundMessage(job, context(1))

    expect(mocks.messageUpdateMany).toHaveBeenCalledWith({
      where: { id: "msg-1", workspaceId: "ws-1", status: "pending" },
      data: { status: "failed" },
    })
  })

  it("sends the text of a direct Instagram attachment after the file", async () => {
    const message = buildMessage()
    Object.assign(message.conversation.channelAccount, { provider: "instagram", externalId: "ig-1", accessTokenEncrypted: "t" })
    mocks.messageFindFirst.mockResolvedValue({ ...message, mediaUrl: "https://cdn.example.uz/p.jpg", mediaType: "image/jpeg" })
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ message_id: "ig-msg-1" }))
    fetchMock.mockResolvedValueOnce(Response.json({ message_id: "ig-msg-1" }))
    fetchMock.mockResolvedValueOnce(new Response("{}", { status: 500 }))
    vi.stubGlobal("fetch", fetchMock)

    const { processOutboundMessage } = await import("@/lib/server/outbound")
    await processOutboundMessage(job, context(1))
    vi.unstubAllGlobals()

    expect(fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init.body)).message)).toEqual([
      expect.objectContaining({ attachment: expect.objectContaining({ type: "image" }) }),
      { text: "salom" },
    ])
    expect(mocks.messageUpdate).toHaveBeenCalledWith({
      where: { id: "msg-1" },
      data: { status: "sent", externalMessageId: "ig-msg-1" },
    })
  })

  it("marks a message failed when it cannot be queued", async () => {
    mocks.queueAdd.mockRejectedValueOnce(new Error("redis down"))

    const { enqueueOutboundMessage } = await import("@/lib/server/outbound")
    await expect(enqueueOutboundMessage(job)).rejects.toThrow("redis down")

    expect(mocks.messageUpdateMany).toHaveBeenCalledWith({
      where: { id: "msg-1", workspaceId: "ws-1", status: "pending" },
      data: { status: "failed" },
    })
  })

  describe("when the worker died on the last attempt", () => {
    it("marks the message failed", async () => {
      mocks.messageFindFirst.mockResolvedValue(buildMessage())

      await import("@/lib/server/outbound")
      await mocks.queue.onAbandoned?.(job)

      expect(mocks.messageUpdateMany).toHaveBeenCalledWith({
        where: { id: "msg-1", workspaceId: "ws-1", status: "pending" },
        data: { status: "failed" },
      })
    })

    it("records it as sent when the provider had already taken it", async () => {
      mocks.messageFindFirst.mockResolvedValue(buildMessage())
      mocks.redisGet.mockResolvedValue({ externalMessageId: "777" })

      await import("@/lib/server/outbound")
      await mocks.queue.onAbandoned?.(job)

      expect(mocks.messageUpdate).toHaveBeenCalledWith({
        where: { id: "msg-1" },
        data: { status: "sent", externalMessageId: "777" },
      })
      expect(mocks.messageUpdateMany).not.toHaveBeenCalled()
    })

    it("leaves a message that is no longer pending alone", async () => {
      mocks.messageFindFirst.mockResolvedValue(buildMessage({ status: "sent" }))

      await import("@/lib/server/outbound")
      await mocks.queue.onAbandoned?.(job)

      expect(mocks.messageUpdateMany).not.toHaveBeenCalled()
      expect(mocks.broadcastRealtime).not.toHaveBeenCalled()
    })
  })

  it("sends a WhatsApp Web document under its own file name", async () => {
    const message = buildMessage()
    message.conversation.channelAccount.provider = "whatsapp"
    const mediaUrl = "https://files.example.com/uploads/ws-1/a1b2/Shartnoma%201.pdf"
    mocks.messageFindFirst.mockResolvedValue({ ...message, mediaUrl, mediaType: "application/pdf" })
    mocks.getWhatsAppClient.mockResolvedValue({})
    mocks.sendWhatsAppMessage.mockResolvedValue({ key: { id: "wa-1" } })

    const { processOutboundMessage } = await import("@/lib/server/outbound")
    await processOutboundMessage(job, context(1))

    expect(mocks.sendWhatsAppMessage).toHaveBeenCalledWith("acc-1", "chat-1", "salom", {
      url: mediaUrl,
      mediaType: "application/pdf",
      fileName: "Shartnoma 1.pdf",
    })
  })

  describe("through the WhatsApp Cloud API", () => {
    const fileUrl = "https://files.example.com/uploads/ws-1/a1b2/pasport.jpg"
    const fetchMock = vi.fn()

    async function send(options: { chatId?: string; mediaUrl?: string; attempt?: number } = {}) {
      const message = buildMessage()
      Object.assign(message.conversation, { externalChatId: options.chatId ?? "998901234567" })
      Object.assign(message.conversation.channelAccount, {
        provider: "whatsapp",
        credentials: { integrationType: "cloud_api" },
        externalId: "106540352242922",
        accessTokenEncrypted: "token",
      })
      mocks.messageFindFirst.mockResolvedValue({
        ...message,
        ...(options.mediaUrl ? { mediaUrl: options.mediaUrl, mediaType: "image/jpeg" } : {}),
      })
      const { processOutboundMessage } = await import("@/lib/server/outbound")
      await processOutboundMessage(job, context(options.attempt ?? 1))
    }

    const sentBody = () => {
      const [, init] = fetchMock.mock.calls.find(([, request]) => request.method === "POST")!
      return JSON.parse(init.body)
    }

    beforeEach(() => {
      vi.stubEnv("R2_PUBLIC_DOMAIN", "https://files.example.com")
      vi.stubGlobal("fetch", fetchMock)
      fetchMock.mockReset()
      fetchMock.mockImplementation(async () => Response.json({ messages: [{ id: "wamid.1" }] }))
    })

    afterEach(() => {
      vi.unstubAllGlobals()
      vi.unstubAllEnvs()
    })

    it.each([
      ["a phone number", "998901234567", { to: "998901234567" }],
      ["a WhatsApp Web address", "998901234567@s.whatsapp.net", { to: "998901234567" }],
      ["the user id of a customer with a hidden number", "UZ.13491208655302741918", { recipient: "UZ.13491208655302741918" }],
    ])("addresses %s", async (_case, chatId, expected) => {
      await send({ chatId })

      const { to, recipient } = sentBody()
      expect({ to, recipient }).toEqual(expected)
    })

    it.each([
      ["retries a rate limit sent as HTTP 400", 131056, false],
      ["gives up on another refusal", 131047, true],
    ])("%s", async (_case, code, isFinal) => {
      fetchMock.mockImplementation(async () => Response.json({ error: { code, message: "refused" } }, { status: 400 }))

      const result = send()

      if (isFinal) await result
      else await expect(result).rejects.toMatchObject({ status: 429 })
      expect(mocks.messageUpdateMany).toHaveBeenCalledTimes(isFinal ? 1 : 0)
    })

    it.each([
      ["an image up to 5 MB as an image", fileUrl, 5 * 1024 * 1024, "image"],
      ["a larger image as a document", fileUrl, 5 * 1024 * 1024 + 1, "document"],
    ])("sends %s", async (_case, mediaUrl, size, type) => {
      fetchMock.mockImplementationOnce(async () => new Response(null, { headers: { "content-length": String(size) } }))

      await send({ mediaUrl })

      expect(sentBody()).toMatchObject({ type, [type]: { link: mediaUrl, caption: "salom" } })
    })

    it("does not open an address outside its own storage to learn the size", async () => {
      await send({ mediaUrl: "http://169.254.169.254/latest/a.jpg" })

      expect(fetchMock.mock.calls.map(([, init]) => init.method)).toEqual(["POST"])
      expect(sentBody().type).toBe("image")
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

    // telegram-service recognises a repeated send by the CRM message id.
    expect(mocks.sendTelegramMessage).toHaveBeenCalledWith("acc-1", "chat-1", "salom", "msg-1", undefined)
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

  it("reconciles a P2002 on externalMessageId as sent and drops the duplicate echo row", async () => {
    mocks.messageFindFirst.mockResolvedValue(buildMessage())
    mocks.messageDeleteMany.mockResolvedValue({ count: 1 })
    mocks.sendTelegramMessage.mockResolvedValue({ id: "local-1", externalMessageId: "777" })
    mocks.messageUpdate
      .mockRejectedValueOnce(Object.assign(new Error("Unique constraint failed"), { code: "P2002" }))
      .mockResolvedValueOnce({})

    const { processOutboundMessage } = await import("@/lib/server/outbound")
    await processOutboundMessage(job, context(1))

    expect(mocks.messageDeleteMany).toHaveBeenCalledWith({
      where: { workspaceId: "ws-1", conversationId: "conv-1", externalMessageId: "777", direction: "out" },
    })
    expect(mocks.messageUpdate).toHaveBeenLastCalledWith({
      where: { id: "msg-1" },
      data: { status: "sent", externalMessageId: "777" },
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
