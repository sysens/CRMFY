import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const ensureSubscriber = vi.fn()
const subscribeToChannels = vi.fn()
const closeSubscriber = vi.fn()
const startMessageSubscriber = vi.fn()
const stopMessageSubscriber = vi.fn()
const sessionManagerStart = vi.fn()
const sessionManagerStop = vi.fn()
const cacheWarmerStart = vi.fn()
const cacheWarmerStop = vi.fn()

vi.mock("@/lib/server/telegram/redis/subscriber", () => ({
  ensureSubscriber,
  subscribeToChannels,
  closeSubscriber,
}))
vi.mock("@/lib/server/telegram/redis/connection", () => ({
  getRedisUrl: () => "redis://localhost:6379",
}))
vi.mock("@/lib/server/telegram/bridge/subscriber", () => ({
  startMessageSubscriber,
  stopMessageSubscriber,
}))
vi.mock("@/lib/server/telegram-session-manager", () => ({
  sessionManager: { start: sessionManagerStart, stop: sessionManagerStop },
}))
vi.mock("@/lib/server/telegram-cache-warmer", () => ({
  cacheWarmer: { start: cacheWarmerStart, stop: cacheWarmerStop },
}))

describe("telegram bridge startup retry", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    delete (globalThis as Record<string, unknown>).__telegramBridgeStarted
    delete (globalThis as Record<string, unknown>).__telegramBridgeRetry
    subscribeToChannels.mockResolvedValue(undefined)
    startMessageSubscriber.mockResolvedValue(true)
    stopMessageSubscriber.mockResolvedValue(undefined)
    closeSubscriber.mockResolvedValue(undefined)
    cacheWarmerStart.mockResolvedValue(undefined)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("retries with backoff while Redis is down and starts once it is reachable", async () => {
    ensureSubscriber.mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValue({})
    const { startTelegramBridge, stopTelegramBridge } = await import("@/lib/server/telegram/bridge/initializer")

    await expect(startTelegramBridge()).resolves.toBe(false)
    expect(ensureSubscriber).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(1_300)
    expect(ensureSubscriber).toHaveBeenCalledTimes(2)
    expect(sessionManagerStart).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(2_300)
    expect(ensureSubscriber).toHaveBeenCalledTimes(3)
    expect(startMessageSubscriber).toHaveBeenCalled()
    expect(sessionManagerStart).toHaveBeenCalledTimes(1)
    await expect(startTelegramBridge()).resolves.toBe(true)

    await vi.advanceTimersByTimeAsync(120_000)
    expect(ensureSubscriber).toHaveBeenCalledTimes(3)

    await stopTelegramBridge()
    expect(sessionManagerStop).toHaveBeenCalled()
  })

  it("treats a failed message subscriber as a failed start and stop cancels the retry", async () => {
    ensureSubscriber.mockResolvedValue({})
    startMessageSubscriber.mockResolvedValue(false)
    const { startTelegramBridge, stopTelegramBridge } = await import("@/lib/server/telegram/bridge/initializer")

    await expect(startTelegramBridge()).resolves.toBe(false)
    expect(sessionManagerStart).not.toHaveBeenCalled()

    await stopTelegramBridge()
    await vi.advanceTimersByTimeAsync(120_000)
    expect(ensureSubscriber).toHaveBeenCalledTimes(1)
  })
})
