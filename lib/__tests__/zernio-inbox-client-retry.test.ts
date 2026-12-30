import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/server/logger", () => ({
  logger: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}))

import {
  listInboxConversations,
  sendInboxMessage,
  ZernioInboxRateLimitError,
} from "@/lib/server/zernio-inbox-client"

describe("zernio inbox client retry policy", () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it("never retries a POST after a network error", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError("fetch failed"))
    vi.stubGlobal("fetch", fetchMock)

    await expect(
      sendInboxMessage("zernio-token", "conv-1", { accountId: "acc-1", message: "salom" })
    ).rejects.toThrow("fetch failed")

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("sends the idempotency key and exposes the HTTP status of a refusal", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("window closed", { status: 400 }))
    vi.stubGlobal("fetch", fetchMock)

    await expect(
      sendInboxMessage("zernio-token", "conv-1", { accountId: "acc-1", message: "salom" }, "msg-1:job-1")
    ).rejects.toMatchObject({ status: 400 })

    const headers = (fetchMock.mock.calls[0][1] as RequestInit).headers as Headers
    expect(headers.get("Idempotency-Key")).toBe("msg-1:job-1")
  })

  it("does not auto-retry a POST on 429", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response("{}", { status: 429, headers: { "retry-after": "0" } }))
    vi.stubGlobal("fetch", fetchMock)

    await expect(
      sendInboxMessage("zernio-token", "conv-1", { accountId: "acc-1", message: "salom" })
    ).rejects.toBeInstanceOf(ZernioInboxRateLimitError)

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("retries GET after a network error and attaches a timeout signal", async () => {
    vi.useFakeTimers()
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [] }), { status: 200 }))
    vi.stubGlobal("fetch", fetchMock)

    const promise = listInboxConversations("zernio-token", { accountId: "acc-1" })
    await vi.advanceTimersByTimeAsync(1_000)
    await expect(promise).resolves.toEqual({ data: [] })

    expect(fetchMock).toHaveBeenCalledTimes(2)
    const init = fetchMock.mock.calls[0][1] as RequestInit
    expect(init.signal).toBeInstanceOf(AbortSignal)
  })

  it("retries GET on 5xx, but not POST", async () => {
    vi.useFakeTimers()
    const getFetch = vi
      .fn()
      .mockResolvedValueOnce(new Response("boom", { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [] }), { status: 200 }))
    vi.stubGlobal("fetch", getFetch)

    const promise = listInboxConversations("zernio-token", { accountId: "acc-1" })
    await vi.advanceTimersByTimeAsync(1_000)
    await expect(promise).resolves.toEqual({ data: [] })
    expect(getFetch).toHaveBeenCalledTimes(2)

    const postFetch = vi.fn().mockResolvedValue(new Response("boom", { status: 503 }))
    vi.stubGlobal("fetch", postFetch)
    await expect(
      sendInboxMessage("zernio-token", "conv-1", { accountId: "acc-1", message: "salom" })
    ).rejects.toThrow("Zernio inbox API error (503)")
    expect(postFetch).toHaveBeenCalledTimes(1)
  })
})
