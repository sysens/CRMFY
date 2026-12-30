import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ findAccount: vi.fn(), publish: vi.fn(), result: vi.fn() }))
vi.mock("@/lib/server/logger", () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/server/db", () => ({ prisma: { channelAccount: { findUnique: mocks.findAccount } } }))
vi.mock("@/lib/server/telegram-metrics", () => ({
  trackMessageSent: vi.fn(),
  withMetrics: (_name: string, run: () => Promise<unknown>) => run(),
}))
vi.mock("@/lib/server/telegram/redis/publisher", () => ({ getReadyPublisher: async () => ({ publish: mocks.publish }) }))
vi.mock("@/lib/server/telegram/redis/subscriber", () => ({
  createResponseWait: async () => ({ result: mocks.result(), cancel: vi.fn() }),
}))

async function refusal() {
  const { sendTelegramMessage } = await import("@/lib/server/telegram/messaging/sender")
  return sendTelegramMessage("acc-1", "42", "salom", "m-1").catch((error: unknown) => error)
}

describe("sendTelegramMessage tells the queue whether to try again", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.findAccount.mockResolvedValue({ workspaceId: "ws-1", status: "connected" })
  })

  it.each([
    { code: "USER_IS_BLOCKED", retryable: false },
    { code: "FLOOD_WAIT", retryable: true, waitSeconds: 75 },
  ])("passes $code of telegram-service on", async ({ code, ...retry }) => {
    mocks.result.mockResolvedValue({ ok: true, response: { success: false, error: "Yuborilmadi", code, ...retry } })

    await expect(refusal()).resolves.toMatchObject({ message: "Yuborilmadi", details: { code }, ...retry })
  })

  it.each([null, { workspaceId: "ws-1", status: "disconnected" }])("gives up when the account is %j", async (account) => {
    mocks.findAccount.mockResolvedValue(account)

    await expect(refusal()).resolves.toMatchObject({ retryable: false })
    expect(mocks.publish).not.toHaveBeenCalled()
  })
})
