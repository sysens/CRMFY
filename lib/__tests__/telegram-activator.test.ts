import { beforeEach, describe, expect, it, vi } from "vitest"

const publishMock = vi.fn()
const createResponseWaitMock = vi.fn()
const getMeMock = vi.fn()

vi.mock("@/lib/server/telegram/redis/publisher", () => ({
  getPublisher: vi.fn(() => ({
    publish: publishMock,
  })),
  getReadyPublisher: vi.fn(async () => ({
    publish: publishMock,
  })),
}))

vi.mock("@/lib/server/telegram/redis/subscriber", () => ({
  createResponseWait: createResponseWaitMock,
}))

vi.mock("@/lib/server/telegram/client/info", () => ({
  getMe: getMeMock,
}))

describe("telegram activator", () => {
  beforeEach(() => {
    publishMock.mockReset()
    createResponseWaitMock.mockReset()
    getMeMock.mockReset()
  })

  it("activation already in progress holatida background activation tugashini kutadi", async () => {
    const { activateTelegramClient } = await import("@/lib/server/telegram/client/activator")

    publishMock.mockResolvedValue(1)
    const response = {
      success: false,
      error: "Activation already in progress",
    }
    createResponseWaitMock.mockResolvedValue({
      promise: Promise.resolve(response),
      result: Promise.resolve({ ok: true, response }),
      cancel: vi.fn(),
    })
    getMeMock
      .mockRejectedValueOnce(new Error("Client not found: tg-1"))
      .mockResolvedValueOnce({
        id: "123",
        firstName: "Muvahhid",
        username: "isfandiyor_z",
      })

    const result = await activateTelegramClient("tg-1")

    expect(result).toMatchObject({
      id: "123",
      firstName: "Muvahhid",
    })
    expect(getMeMock).toHaveBeenCalledTimes(2)
  })
})
