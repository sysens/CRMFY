import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  hasResourceActionForAuth: vi.fn(),
  assertConversationAccess: vi.fn(),
  conversationFindFirst: vi.fn(),
  messageFindFirst: vi.fn(),
  editZernioMessage: vi.fn(),
  deleteZernioMessage: vi.fn(),
  editTelegramMessage: vi.fn(),
  applyMessageEdit: vi.fn(),
  softDeleteMessage: vi.fn(),
}))

vi.mock("@/lib/server/auth", () => ({
  getAuth: vi.fn(async () => ({
    user: { id: "user-1" },
    workspace: { id: "ws-1" },
    membership: { role: "member" },
  })),
}))
vi.mock("@/lib/server/csrf", () => ({
  validateCsrfToken: vi.fn(async () => ({ valid: true })),
  isMutatingMethod: () => true,
}))
vi.mock("@/lib/server/permissions", () => ({
  hasPermissionForAuth: vi.fn(async () => true),
  hasResourceActionForAuth: mocks.hasResourceActionForAuth,
}))
vi.mock("@/lib/server/services/conversation-access", () => ({
  assertConversationAccess: mocks.assertConversationAccess,
}))
vi.mock("@/lib/server/services/conversation-message.service", () => ({
  conversationMessageService: {
    softDeleteMessage: mocks.softDeleteMessage,
  },
}))
vi.mock("@/lib/server/inbox/message-edit", () => ({ applyMessageEdit: mocks.applyMessageEdit }))
vi.mock("@/lib/server/telegram/messaging/sender", () => ({ editTelegramMessage: mocks.editTelegramMessage }))
vi.mock("@/lib/server/zernio-inbox-actions", () => ({
  editZernioMessage: mocks.editZernioMessage,
  deleteZernioMessage: mocks.deleteZernioMessage,
}))
vi.mock("@/lib/server/logger", () => ({
  logger: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}))
vi.mock("@/lib/server/db", () => ({
  prisma: {
    conversation: { findFirst: mocks.conversationFindFirst },
    message: { findFirst: mocks.messageFindFirst },
  },
  getIsolatedPrisma: vi.fn(() => ({})),
  runWithDbRequestScope: vi.fn(async (_scope: unknown, fn: () => Promise<Response>) => fn()),
}))

import { DELETE, PATCH } from "../route"

const URL_BASE = "http://localhost/api/inbox/conversations/conv-1/messages/msg-1"
const context = { params: Promise.resolve({ id: "conv-1", messageId: "msg-1" }) }
const channelAccount = { id: "acc-1", provider: "instagram" }
const conversation = { id: "conv-1", externalChatId: "chat-ext-1", channelAccount }

const edit = (body: unknown = { text: "Yangi matn" }) =>
  PATCH(
    new NextRequest(URL_BASE, { method: "PATCH", body: typeof body === "string" ? body : JSON.stringify(body) }),
    context
  )
const remove = () => DELETE(new NextRequest(URL_BASE, { method: "DELETE" }), context)

const methods = [
  ["PATCH", edit, "edit", mocks.editZernioMessage, mocks.applyMessageEdit],
  ["DELETE", remove, "delete", mocks.deleteZernioMessage, mocks.softDeleteMessage],
] as const

describe("edit and delete message routes", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.hasResourceActionForAuth.mockResolvedValue(true)
    mocks.assertConversationAccess.mockResolvedValue(undefined)
    mocks.conversationFindFirst.mockResolvedValue(conversation)
    mocks.messageFindFirst.mockResolvedValue({ externalMessageId: "ext-9" })
    mocks.editZernioMessage.mockResolvedValue(true)
    mocks.deleteZernioMessage.mockResolvedValue(true)
  })

  it("edits the message in the channel first and then stores the trimmed text", async () => {
    const res = await edit({ text: "  Yangi matn  " })

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true })
    expect(mocks.editZernioMessage).toHaveBeenCalledWith({
      account: channelAccount,
      conversationId: "chat-ext-1",
      messageId: "ext-9",
      text: "Yangi matn",
    })
    expect(mocks.applyMessageEdit).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      conversationId: "conv-1",
      messageId: "msg-1",
      text: "Yangi matn",
    })
  })

  it("edits a Telegram message through its own account", async () => {
    mocks.conversationFindFirst.mockResolvedValue({
      ...conversation,
      channelAccount: { id: "tg-1", provider: "telegram" },
    })

    expect(await (await edit()).json()).toEqual({ success: true })
    expect(mocks.editTelegramMessage).toHaveBeenCalledWith({
      channelAccountId: "tg-1",
      chatId: "chat-ext-1",
      externalMessageId: "ext-9",
      text: "Yangi matn",
    })
    expect(mocks.editZernioMessage).not.toHaveBeenCalled()
    expect(mocks.applyMessageEdit).toHaveBeenCalledTimes(1)
  })

  it("keeps the stored text when Telegram refuses the edit", async () => {
    mocks.conversationFindFirst.mockResolvedValue({
      ...conversation,
      channelAccount: { id: "tg-1", provider: "telegram" },
    })
    mocks.editTelegramMessage.mockRejectedValueOnce(new Error("48 soatdan oshgan"))

    const res = await edit()

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: "48 soatdan oshgan" })
    expect(mocks.applyMessageEdit).not.toHaveBeenCalled()
  })

  it("deletes an album item by the ID of its message and hides it in the chat", async () => {
    mocks.messageFindFirst.mockResolvedValue({ externalMessageId: "ext-9#2" })

    const res = await remove()

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true })
    expect(mocks.deleteZernioMessage).toHaveBeenCalledWith({
      account: channelAccount,
      conversationId: "chat-ext-1",
      messageId: "ext-9",
    })
    expect(mocks.softDeleteMessage).toHaveBeenCalledWith("msg-1")
  })

  it.each([
    ["broken JSON", "{"],
    ["no text", {}],
    ["only spaces", { text: "   " }],
    ["text over the limit", { text: "a".repeat(4097) }],
  ])("rejects an edit with %s", async (_label, body) => {
    const res = await edit(body)

    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe("Maydonlar noto'g'ri to'ldirilgan.")
    expect(mocks.conversationFindFirst).not.toHaveBeenCalled()
  })

  it("accepts an edit of exactly 4096 characters", async () => {
    expect((await edit({ text: "a".repeat(4096) })).status).toBe(200)
  })

  describe.each(methods)("%s", (_method, call, action, channelCall, localWrite) => {
    it("needs the inbox permission of the action", async () => {
      mocks.hasResourceActionForAuth.mockResolvedValue(false)

      const res = await call()

      expect(res.status).toBe(403)
      expect(await res.json()).toMatchObject({ permission: `inbox:${action}` })
      expect(mocks.hasResourceActionForAuth).toHaveBeenCalledWith(expect.anything(), "inbox", action)
      expect(mocks.conversationFindFirst).not.toHaveBeenCalled()
    })

    it("looks the chat and the message up inside the workspace only", async () => {
      await call()

      expect(mocks.conversationFindFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: "conv-1", workspaceId: "ws-1", deletedAt: null } })
      )
      expect(mocks.messageFindFirst).toHaveBeenCalledWith({
        where: { id: "msg-1", workspaceId: "ws-1", conversationId: "conv-1", deletedAt: null },
        select: { externalMessageId: true },
      })
      expect(mocks.assertConversationAccess).toHaveBeenCalledWith(
        expect.objectContaining({ workspace: { id: "ws-1" } }),
        conversation,
        `inbox:${action}_all`
      )
    })

    it("keeps the stored message when the channel cannot do it", async () => {
      channelCall.mockResolvedValue(false)

      const res = await call()

      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ success: false })
      expect(localWrite).not.toHaveBeenCalled()
    })

    it("keeps the stored message when the channel request fails", async () => {
      channelCall.mockRejectedValue(new Error("Kanal javob bermadi"))

      const res = await call()

      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error: "Kanal javob bermadi" })
      expect(localWrite).not.toHaveBeenCalled()
    })

    it("does not touch a chat of another operator", async () => {
      mocks.assertConversationAccess.mockRejectedValue(new Error("Forbidden"))

      const res = await call()

      expect(res.status).toBe(403)
      expect((await res.json()).error).toBe("Bu chatga ruxsatingiz yo'q.")
      expect(channelCall).not.toHaveBeenCalled()
      expect(localWrite).not.toHaveBeenCalled()
    })

    it.each([
      ["the chat", () => mocks.conversationFindFirst.mockResolvedValue(null)],
      ["the message", () => mocks.messageFindFirst.mockResolvedValue(null)],
      ["the channel ID", () => mocks.messageFindFirst.mockResolvedValue({ externalMessageId: null })],
    ])("returns 404 when %s is missing", async (_label, arrange) => {
      arrange()

      expect((await call()).status).toBe(404)
      expect(channelCall).not.toHaveBeenCalled()
      expect(localWrite).not.toHaveBeenCalled()
    })
  })
})
