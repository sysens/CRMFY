import bigInt from "big-integer"
import type { Redis } from "ioredis"
import { Api, type TelegramClient } from "telegram"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  findMessage: vi.fn(),
  updateMessage: vi.fn(),
  broadcast: vi.fn(),
  invalidate: vi.fn(),
  publish: vi.fn(),
  result: vi.fn(),
}))
vi.mock("../../telegram-service/config", () => ({ API_ID: 1, API_HASH: "hash", prisma: {} }))
vi.mock("@/lib/server/logger", () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/server/db", () => ({
  prisma: { message: { findFirst: mocks.findMessage, update: mocks.updateMessage } },
}))
vi.mock("@/lib/server/realtime", () => ({ broadcastConversationUpdated: mocks.broadcast }))
vi.mock("@/lib/server/cache/workspace-cache", () => ({ invalidateConversationsCache: mocks.invalidate }))
vi.mock("@/lib/server/telegram/redis/publisher", () => ({ getReadyPublisher: async () => ({ publish: mocks.publish }) }))
vi.mock("@/lib/server/telegram/redis/subscriber", () => ({
  createResponseWait: async () => ({ result: mocks.result(), cancel: vi.fn() }),
}))

beforeEach(() => vi.clearAllMocks())
afterEach(() => vi.useRealTimers())

describe("telegram-service edits a sent message", () => {
  const request = { channelAccountId: "acc-1", chatId: "42", externalMessageId: 7, text: "qancha", requestId: "r-1" }

  async function edit(original: object | undefined, invoke = vi.fn(async (_request: unknown) => ({}))) {
    const { handleEditMessage } = await import("../../telegram-service/handlers/edit")
    const { activeClients } = await import("../../telegram-service/state")
    const publish = vi.fn(async (_channel: string, _payload: string) => 1)
    activeClients.set("acc-1", {
      connected: true,
      getInputEntity: async () => new Api.InputPeerUser({ userId: bigInt(42), accessHash: bigInt(7) }),
      getMessages: async () => [original],
      invoke,
    } as unknown as TelegramClient)
    await handleEditMessage({ status: "ready", publish } as unknown as Redis, request)
    expect(publish).toHaveBeenCalledTimes(1)
    return { invoke, response: JSON.parse(publish.mock.calls[0][1]) as Record<string, unknown> }
  }

  it("changes the text and tells the CRM", async () => {
    const link = [new Api.MessageEntityUrl({ offset: 0, length: 5 })]
    const { invoke, response } = await edit({ out: true, message: "ancha", entities: link })

    expect(invoke.mock.calls[0][0]).toMatchObject({ id: 7, message: "qancha" })
    expect(response).toEqual({ requestId: "r-1", success: true })
  })

  it("treats a repeated request as done", async () => {
    const repeated = vi.fn(async () => {
      throw new Error("400: MESSAGE_NOT_MODIFIED (caused by messages.EditMessage)")
    })
    const { response } = await edit({ out: true, message: "qancha" }, repeated)
    expect(response).toEqual({ requestId: "r-1", success: true })
  })

  it.each([
    ["a customer's message", { out: false, message: "ancha" }, "MESSAGE_ID_INVALID"],
    ["a deleted message", undefined, "MESSAGE_ID_INVALID"],
    [
      "bold text that a plain edit would spoil",
      { out: true, message: "ancha", entities: [new Api.MessageEntityBold({ offset: 0, length: 5 })] },
      "MESSAGE_HAS_FORMATTING",
    ],
  ])("refuses %s", async (_label, original, code) => {
    const { invoke, response } = await edit(original)
    expect(invoke).not.toHaveBeenCalled()
    expect(response).toMatchObject({ success: false, code })
  })

  it("explains that the time for editing is over", async () => {
    const late = vi.fn(async () => {
      throw new Error("400: MESSAGE_EDIT_TIME_EXPIRED (caused by messages.EditMessage)")
    })
    const { response } = await edit({ out: true, message: "ancha" }, late)
    expect(response).toMatchObject({ success: false, error: expect.stringContaining("48 soat") })
  })
})

describe("a message edited in the Telegram app", () => {
  const saved = { id: "m-1", conversationId: "conv-1", text: "ancha" }

  async function receive(text: string, sentAt = 0) {
    const { handleMessageEdited } = await import("@/lib/server/telegram/messaging/message-edited")
    await handleMessageEdited({
      type: "message_edited", channelAccountId: "acc-1", workspaceId: "ws-1", chatId: "42", messageId: 7, text, sentAt,
    })
  }

  it("gets the new text in the CRM and in open chats", async () => {
    mocks.findMessage.mockResolvedValue(saved)
    await receive("qancha")

    expect(mocks.findMessage.mock.calls[0][0].where).toMatchObject({
      workspaceId: "ws-1",
      externalMessageId: "7",
      conversation: { channelAccountId: "acc-1" },
    })
    expect(mocks.updateMessage).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "m-1" }, data: { text: "qancha" } })
    )
    expect(mocks.broadcast).toHaveBeenCalledWith("ws-1", "conv-1", { editedMessages: [{ id: "m-1", text: "qancha" }] })
    expect(mocks.invalidate).toHaveBeenCalledWith("ws-1")
  })

  it.each([
    ["the text is the same", saved],
    ["the message is not in the CRM", null],
  ])("changes nothing when %s", async (_label, found) => {
    mocks.findMessage.mockResolvedValue(found)
    await receive("ancha")

    expect(mocks.findMessage).toHaveBeenCalledTimes(1)
    expect(mocks.updateMessage).not.toHaveBeenCalled()
    expect(mocks.broadcast).not.toHaveBeenCalled()
  })

  it("waits for a new message that is still being saved", async () => {
    vi.useFakeTimers()
    mocks.findMessage.mockResolvedValueOnce(null).mockResolvedValue(saved)
    const done = receive("qancha", Date.now())
    await vi.advanceTimersByTimeAsync(3_000)
    await done

    expect(mocks.updateMessage).toHaveBeenCalledTimes(1)
  })
})

describe("editTelegramMessage", () => {
  const input = { channelAccountId: "acc-1", chatId: "42", externalMessageId: "7", text: "qancha" }
  const editTelegramMessage = async (values = input) =>
    (await import("@/lib/server/telegram/messaging/sender")).editTelegramMessage(values)

  it("asks telegram-service for the edit", async () => {
    mocks.result.mockResolvedValue({ ok: true, response: { success: true } })
    await editTelegramMessage()

    const [channel, payload] = mocks.publish.mock.calls[0]
    expect(channel).toContain("telegram:edit-message")
    expect(JSON.parse(payload)).toEqual({ ...input, externalMessageId: 7, requestId: expect.any(String) })
  })

  it.each([
    [{ ok: true, response: { success: false, error: "48 soatdan oshgan" } }, "48 soatdan oshgan"],
    [{ ok: false, reason: "timeout" }, "Telegram javob bermadi"],
  ])("passes the reason on: %j", async (result, message) => {
    mocks.result.mockResolvedValue(result)
    await expect(editTelegramMessage()).rejects.toThrow(message)
  })

  it("does not send an ID that is not Telegram's", async () => {
    await expect(editTelegramMessage({ ...input, externalMessageId: "abc" })).rejects.toThrow()
    expect(mocks.publish).not.toHaveBeenCalled()
  })
})
