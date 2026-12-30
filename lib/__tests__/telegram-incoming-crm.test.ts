import { beforeEach, describe, expect, it, vi } from "vitest"

const loggerInfo = vi.fn()
const redisPublish = vi.fn()
const waitForMediaResponse = vi.fn()
const updateMany = vi.fn()

vi.mock("@/lib/server/logger", () => ({
  logger: { info: loggerInfo, warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))
vi.mock("@/lib/server/db", () => ({ prisma: { message: { updateMany } } }))
vi.mock("@/lib/server/redis", () => ({ redis: { publish: redisPublish } }))
vi.mock("@/lib/server/queue", () => ({ telegramMediaQueue: { add: vi.fn() } }))
vi.mock("@/lib/server/events", () => ({ emitEvent: vi.fn(), recordTimelineEvent: vi.fn() }))
vi.mock("@/lib/server/realtime", () => ({ broadcastRealtime: vi.fn() }))
vi.mock("@/lib/server/services/inbox-lead-bridge", () => ({ ensureLeadForConversation: vi.fn() }))
// Lock already held: a normal message stops right after it is logged.
vi.mock("@/lib/server/telegram/redis/publisher", () => ({
  getReadyPublisher: vi.fn(async () => ({ set: vi.fn(async () => null) })),
  getPublisher: vi.fn(),
}))
vi.mock("@/lib/server/telegram-media-handler", () => ({
  acquireTelegramMediaDownloadLock: vi.fn(async () => true),
  cacheTelegramMediaResponse: vi.fn(),
  getCachedTelegramMediaResponse: vi.fn(async () => null),
  releaseTelegramMediaDownloadLock: vi.fn(),
  waitForCachedTelegramMediaResponse: vi.fn(),
  waitForMediaResponse,
  TELEGRAM_MEDIA_PROCESSING_TIMEOUT_MS: 1_000,
  TELEGRAM_MEDIA_WAIT_TIMEOUT_MS: 1_000,
}))

describe("telegram CRM side", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("Telegram xizmat akkaunti (777000) xabarini saqlamaydi va logga yozmaydi", async () => {
    const { handleIncomingTelegramMessage } = await import("@/lib/server/telegram/messaging/receiver")
    const message = { channelAccountId: "acc-1", workspaceId: "ws-1", messageId: 1, text: "Login code: 12345" }
    loggerInfo.mockClear() // modules log while loading

    await handleIncomingTelegramMessage({ ...message, chatId: "777000" } as never)
    expect(loggerInfo).not.toHaveBeenCalled()

    await handleIncomingTelegramMessage({ ...message, chatId: "42" } as never)
    expect(loggerInfo).toHaveBeenCalledTimes(1)
    // The receiver has a large import graph; loading it alone can take several seconds.
  }, 30_000)

  it("media yuklash so'rovida fayl nomi va turini yuboradi", async () => {
    const { processTelegramMediaJob } = await import("@/lib/server/telegram-media-job")
    waitForMediaResponse.mockResolvedValue({ success: true, url: "https://cdn.test/a.pdf" })

    await processTelegramMediaJob({
      channelAccountId: "acc-1",
      workspaceId: "ws-1",
      conversationId: "c-1",
      messageId: "m-1",
      fileId: "123_456_cmVm",
      fileName: "Паспорт.pdf",
      mediaType: "application/pdf",
    })

    expect(JSON.parse(redisPublish.mock.calls[0]?.[1] as string)).toMatchObject({
      fileId: "123_456_cmVm",
      fileName: "Паспорт.pdf",
      mediaType: "application/pdf",
    })
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: "m-1", workspaceId: "ws-1" },
      data: { mediaUrl: "https://cdn.test/a.pdf" },
    })
  })
})
