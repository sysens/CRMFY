import { EventEmitter } from "node:events"

import { beforeEach, describe, expect, it, vi } from "vitest"

const handleIncomingTelegramMessage = vi.fn()
const queueAdd = vi.fn()

class FakeRedis extends EventEmitter {
  status = "ready"
  connect = vi.fn(async () => undefined)
  subscribe = vi.fn(async () => 2)
  quit = vi.fn(async () => "OK")
  disconnect = vi.fn()
}
let connection: FakeRedis

vi.mock("@/lib/server/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))
vi.mock("@/lib/server/queue", () => ({ createQueue: () => ({ add: queueAdd }) }))
vi.mock("@/lib/server/realtime", () => ({ broadcastRealtime: vi.fn() }))
vi.mock("@/lib/server/telegram/redis/connection", () => ({
  getRedisUrl: () => "redis://localhost:6379",
  createRedisConnection: () => connection,
}))
vi.mock("@/lib/server/telegram/messaging/receiver", () => ({ handleIncomingTelegramMessage }))
vi.mock("@/lib/server/telegram/messaging/read-receipt", () => ({ handleReadReceipt: vi.fn() }))
vi.mock("@/lib/server/telegram/messaging/inbox-read", () => ({
  handleInboxRead: vi.fn(),
  handleInboxUnreadSnapshot: vi.fn(),
}))
vi.mock("@/lib/server/telegram/session/terminator", () => ({ handleSessionTerminated: vi.fn() }))
vi.mock("@/lib/server/telegram/contact-status", () => ({ saveTelegramUserStatus: vi.fn() }))

const payload = { channelAccountId: "acc-1", workspaceId: "ws-1", chatId: "42", messageId: 7, text: "salom", timestamp: 1 }

async function receive() {
  const { telegramChannels } = await import("@/lib/server/telegram/config/channels")
  connection.emit("message", telegramChannels.message, JSON.stringify(payload))
}

describe("telegram incoming messages that cannot be saved", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    connection = new FakeRedis()
  })

  it("queues only the failed message for retry", async () => {
    const { startMessageSubscriber, stopMessageSubscriber } = await import("@/lib/server/telegram/bridge/subscriber")
    await startMessageSubscriber()

    handleIncomingTelegramMessage.mockResolvedValueOnce(undefined)
    await receive()
    handleIncomingTelegramMessage.mockRejectedValueOnce(new Error("database is down"))
    await receive()

    await vi.waitFor(() => expect(queueAdd).toHaveBeenCalled())
    expect(queueAdd).toHaveBeenCalledTimes(1)
    expect(queueAdd).toHaveBeenCalledWith(
      "save-telegram-message",
      expect.objectContaining(payload),
      { delay: 5_000, maxAttempts: 10 }
    )
    await stopMessageSubscriber()
  })

  it("waits for a running save when it stops", async () => {
    const { startMessageSubscriber, stopMessageSubscriber } = await import("@/lib/server/telegram/bridge/subscriber")
    await startMessageSubscriber()

    let finishSave: () => void = () => {}
    handleIncomingTelegramMessage.mockReturnValueOnce(new Promise<void>((resolve) => { finishSave = resolve }))
    await receive()

    let stopped = false
    const stopping = stopMessageSubscriber().then(() => { stopped = true })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(stopped).toBe(false)

    finishSave()
    await stopping
    expect(stopped).toBe(true)
  })
})
