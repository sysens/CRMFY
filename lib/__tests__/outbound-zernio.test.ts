import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  messageUpdate: vi.fn(async () => ({})),
  messageUpdateMany: vi.fn(async () => ({ count: 1 })),
  sendZernio: vi.fn(),
}))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    message: {
      findFirst: vi.fn(async () => ({
        id: "msg-1",
        workspaceId: "ws-1",
        conversationId: "conv-1",
        text: "salom",
        mediaUrl: null,
        mediaType: null,
        status: "pending",
        createdAt: new Date("2026-10-01T10:00:00.000Z"),
        conversation: {
          id: "conv-1",
          externalChatId: "zc-1",
          channelAccount: { id: "acc-1", provider: "instagram", status: "connected", credentials: null },
        },
      })),
      count: vi.fn(async () => 0),
      update: mocks.messageUpdate,
      updateMany: mocks.messageUpdateMany,
    },
    conversation: { updateMany: vi.fn(async () => ({ count: 1 })) },
  },
}))
vi.mock("@/lib/server/redis", () => ({
  redis: {
    set: vi.fn(async () => "OK"),
    get: vi.fn(async () => null),
    del: vi.fn(async () => 1),
    eval: vi.fn(async () => 1),
  },
}))
vi.mock("@/lib/server/logger", () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))
vi.mock("@/lib/server/events", () => ({ emitEvent: vi.fn(), recordTimelineEvent: vi.fn() }))
vi.mock("@/lib/server/realtime", () => ({ broadcastRealtime: vi.fn(async () => {}) }))
vi.mock("@/lib/server/queue", () => ({
  createQueue: () => ({ add: vi.fn() }),
  JobDeferredError: class extends Error {},
}))
vi.mock("@/lib/server/telegram", () => ({ sendTelegramMessage: vi.fn() }))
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
vi.mock("@/lib/server/whatsapp-accounts", () => ({ getWhatsAppCloudPhoneNumberId: () => null }))
vi.mock("@/lib/server/httpsms-client", () => ({ sendHttpsmsMessage: vi.fn() }))
vi.mock("@/lib/server/zernio-inbox-actions", () => ({
  isZernioInboxAccount: () => true,
  sendZernioConversationMessage: mocks.sendZernio,
}))

import { processOutboundMessage } from "@/lib/server/outbound"

const job = { workspaceId: "ws-1", conversationId: "conv-1", messageId: "msg-1" }
const context = (attempt: number, jobId = "job-1") => ({
  jobId,
  attempt,
  maxAttempts: 8,
  isFinalAttempt: false,
  queuedAt: Date.now(),
  isStepCompleted: () => false,
  markStepCompleted: async () => {},
})
const httpError = (status: number) => Object.assign(new Error(`Zernio inbox API error (${status})`), { status })
const statusWrites = () =>
  [...mocks.messageUpdate.mock.calls, ...mocks.messageUpdateMany.mock.calls]
    .flat()
    .map((args) => (args as { data?: { status?: string } }).data?.status)

describe("outbound messages through Zernio", () => {
  beforeEach(() => vi.clearAllMocks())

  it("retries a lost response with the same idempotency key, a manual resend with a new one", async () => {
    mocks.sendZernio.mockRejectedValueOnce(new Error("Zernio inbox request timed out after 15000ms"))
    mocks.sendZernio.mockResolvedValue({ success: true, data: { messageId: "zm-1" } })

    await expect(processOutboundMessage(job, context(1))).rejects.toThrow("timed out")
    expect(statusWrites()).toEqual([])
    await processOutboundMessage(job, context(2))
    await processOutboundMessage(job, context(1, "job-2"))

    const keys = mocks.sendZernio.mock.calls.map((call) => call[0].idempotencyKey)
    expect(keys[0]).toBe(keys[1])
    expect(keys[2]).not.toBe(keys[0])
  })

  it.each([400, 403, 422, 500, 502])("fails at once on HTTP %i", async (status) => {
    mocks.sendZernio.mockRejectedValue(httpError(status))

    await expect(processOutboundMessage(job, context(1))).resolves.toBeUndefined()

    expect(statusWrites()).toContain("failed")
  })

  it.each([409, 429, 503])("keeps the message pending on HTTP %i", async (status) => {
    mocks.sendZernio.mockRejectedValue(httpError(status))

    await expect(processOutboundMessage(job, context(1))).rejects.toMatchObject({ status })

    expect(statusWrites()).toEqual([])
  })
})
