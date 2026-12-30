import bigInt from "big-integer"
import type { Redis } from "ioredis"
import { Api, type TelegramClient } from "telegram"
import { FloodWaitError } from "telegram/errors"
import { beforeEach, describe, expect, it, vi } from "vitest"

const prismaMock = vi.hoisted(() => ({
  channelAccount: { findUnique: vi.fn(async () => ({ workspaceId: "ws-1" })), update: vi.fn(async () => ({})) },
  telegramSession: { update: vi.fn(async () => ({})) },
}))
vi.mock("../../telegram-service/config", () => ({ API_ID: 1, API_HASH: "hash", prisma: prismaMock }))

const stored = new Map<string, string>()
const publish = vi.fn(async (_channel: string, _payload: string) => 1)
const publisher = {
  status: "ready",
  publish,
  get: vi.fn(async (key: string) => stored.get(key) ?? null),
  setex: vi.fn(async (key: string, _ttl: number, value: string) => {
    stored.set(key, value)
    return "OK"
  }),
} as unknown as Redis

const sentResults = () => publish.mock.calls.map((call) => JSON.parse(call[1]) as Record<string, unknown>)
const request = { channelAccountId: "acc-1", chatId: "42", text: "salom", messageId: "m-1" }

async function useClient(sendMessage: () => Promise<{ id: number }>) {
  const { activeClients } = await import("../../telegram-service/state")
  const peer = new Api.InputPeerUser({ userId: bigInt(42), accessHash: bigInt(7) })
  activeClients.set("acc-1", {
    connected: true,
    getInputEntity: async () => peer,
    sendMessage,
  } as unknown as TelegramClient)
}

describe("telegram-service finds a dead session during a request", () => {
  beforeEach(() => {
    stored.clear()
    vi.clearAllMocks()
  })

  it.each(["send", "getMe"])("%s: closes the client and tells the CRM why", async (kind) => {
    const { handleSendMessage } = await import("../../telegram-service/handlers/send")
    const { handleGetMe } = await import("../../telegram-service/handlers/get-me")
    const { activeClients } = await import("../../telegram-service/state")
    const revoked = async () => { throw new Error("401: SESSION_REVOKED (caused by messages.SendMessage)") }
    const destroy = vi.fn(async () => {})
    await useClient(revoked)
    Object.assign(activeClients.get("acc-1") ?? {}, { getMe: revoked, destroy })

    if (kind === "send") await handleSendMessage(publisher, request)
    else await handleGetMe(publisher, { channelAccountId: "acc-1", requestId: "r-1" })

    const announced = publish.mock.calls.filter(([channel]) => channel.endsWith("session-terminated"))
    expect(announced.map((call) => JSON.parse(call[1]))).toEqual([
      { channelAccountId: "acc-1", workspaceId: "ws-1", reason: "session_revoked" },
    ])
    expect(destroy).toHaveBeenCalledTimes(1)
    expect(activeClients.has("acc-1")).toBe(false)
    expect(sentResults().at(-1)).toMatchObject({ success: false })
  })
})

describe("telegram-service sends a CRM message once", () => {
  beforeEach(() => {
    stored.clear()
    vi.clearAllMocks()
  })

  it("answers a repeated request with the stored result", async () => {
    const { handleSendMessage } = await import("../../telegram-service/handlers/send")
    const sendMessage = vi.fn(async () => ({ id: 9 }))
    await useClient(sendMessage)

    await handleSendMessage(publisher, request)
    await handleSendMessage(publisher, request)

    expect(sendMessage).toHaveBeenCalledTimes(1)
    expect(sentResults()).toMatchObject([
      { messageId: "m-1", success: true, externalMessageId: 9 },
      { messageId: "m-1", success: true, externalMessageId: 9 },
    ])
  })

  it("ignores a repeat while the first request still waits for Telegram", async () => {
    const { handleSendMessage } = await import("../../telegram-service/handlers/send")
    let finish: (value: { id: number }) => void = () => {}
    const sendMessage = vi.fn(() => new Promise<{ id: number }>((resolve) => { finish = resolve }))
    await useClient(sendMessage)

    const first = handleSendMessage(publisher, request)
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalled())
    await handleSendMessage(publisher, request)
    finish({ id: 9 })
    await first

    expect(sendMessage).toHaveBeenCalledTimes(1)
    expect(sentResults()).toHaveLength(1)
  })

  it("sends again after a failure and when the stuck client was replaced", async () => {
    const { handleSendMessage } = await import("../../telegram-service/handlers/send")
    await useClient(vi.fn(async () => { throw new Error("CHAT_WRITE_FORBIDDEN") }))
    await handleSendMessage(publisher, request)
    expect(sentResults()).toMatchObject([{ success: false }])

    const neverSettles = vi.fn(() => new Promise<{ id: number }>(() => {}))
    await useClient(neverSettles)
    void handleSendMessage(publisher, request)
    await vi.waitFor(() => expect(neverSettles).toHaveBeenCalled())

    const sendMessage = vi.fn(async () => ({ id: 10 }))
    await useClient(sendMessage)
    await handleSendMessage(publisher, request)
    expect(sendMessage).toHaveBeenCalledTimes(1)
  })

  it.each([
    { reason: "400: USER_IS_BLOCKED (caused by messages.SendMessage)", answer: { code: "USER_IS_BLOCKED", retryable: false } },
    { reason: "400: INPUT_USER_DEACTIVATED (caused by messages.SendMessage)", answer: { code: "INPUT_USER_DEACTIVATED", retryable: false } },
    { reason: "400: PEER_FLOOD (caused by messages.SendMessage)", answer: { code: "PEER_FLOOD", retryable: false } },
    { reason: "ETIMEDOUT", answer: { retryable: true } },
  ])("tells the CRM whether $reason is worth another attempt", async ({ reason, answer }) => {
    const { handleSendMessage } = await import("../../telegram-service/handlers/send")
    const { activeClients } = await import("../../telegram-service/state")
    await useClient(async () => { throw new Error(reason) })

    await handleSendMessage(publisher, request)

    expect(sentResults()).toMatchObject([{ messageId: "m-1", success: false, ...answer }])
    // The recipient's account is gone, not this one.
    expect(activeClients.has("acc-1")).toBe(true)
  })

  it("passes the length of a flood wait on, and lets an account that is still starting try again", async () => {
    const { handleSendMessage } = await import("../../telegram-service/handlers/send")
    const { activeClients } = await import("../../telegram-service/state")
    await useClient(async () => { throw new FloodWaitError({ request: new Api.auth.LogOut(), capture: 75 }) })
    await handleSendMessage(publisher, request)
    activeClients.delete("acc-1")
    await handleSendMessage(publisher, request)

    expect(sentResults()).toMatchObject([
      { success: false, retryable: true, waitSeconds: 75 },
      { success: false, retryable: true },
    ])
  })

  it("sends again on the same client when the first request was lost", async () => {
    const { handleSendMessage } = await import("../../telegram-service/handlers/send")
    const sendMessage = vi
      .fn(async () => ({ id: 11 }))
      .mockImplementationOnce(() => new Promise<{ id: number }>(() => {}))
    await useClient(sendMessage)
    void handleSendMessage(publisher, request)
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledTimes(1))

    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 6 * 60 * 1000 })
    try {
      await handleSendMessage(publisher, request)
    } finally {
      vi.useRealTimers()
    }
    expect(sendMessage).toHaveBeenCalledTimes(2)
    expect(sentResults()).toMatchObject([{ success: true, externalMessageId: 11 }])
  })
})
