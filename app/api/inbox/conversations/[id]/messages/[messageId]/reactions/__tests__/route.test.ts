import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  hasResourceActionForAuth: vi.fn(),
  assertConversationAccess: vi.fn(),
  conversationFindFirst: vi.fn(),
  messageFindFirst: vi.fn(),
  addZernioReaction: vi.fn(),
  removeZernioReaction: vi.fn(),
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
vi.mock("@/lib/server/zernio-inbox-actions", () => ({
  addZernioReaction: mocks.addZernioReaction,
  removeZernioReaction: mocks.removeZernioReaction,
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

import { DELETE, POST } from "../route"

const URL_BASE = "http://localhost/api/inbox/conversations/conv-1/messages/msg-1/reactions"
const context = { params: Promise.resolve({ id: "conv-1", messageId: "msg-1" }) }
const channelAccount = { id: "acc-1", provider: "instagram" }

const add = (body: unknown = { emoji: "👍" }) =>
  POST(
    new NextRequest(URL_BASE, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }),
    context
  )
const remove = () => DELETE(new NextRequest(URL_BASE, { method: "DELETE" }), context)

const methods = [
  ["POST", add, mocks.addZernioReaction, { emoji: "👍" }],
  ["DELETE", remove, mocks.removeZernioReaction, {}],
] as const

describe("message reaction route", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.hasResourceActionForAuth.mockResolvedValue(true)
    mocks.assertConversationAccess.mockResolvedValue(undefined)
    mocks.conversationFindFirst.mockResolvedValue({ id: "conv-1", externalChatId: "chat-ext-1", channelAccount })
    mocks.messageFindFirst.mockResolvedValue({ externalMessageId: "ext-9#1" })
    mocks.addZernioReaction.mockResolvedValue(true)
    mocks.removeZernioReaction.mockResolvedValue(true)
  })

  it.each([
    ["broken JSON", "{"],
    ["no emoji", {}],
    ["only spaces", { emoji: "  " }],
    ["a text instead of an emoji", { emoji: "a".repeat(17) }],
  ])("rejects a reaction with %s", async (_label, body) => {
    const res = await add(body)

    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe("Maydonlar noto'g'ri to'ldirilgan.")
    expect(mocks.addZernioReaction).not.toHaveBeenCalled()
  })

  describe.each(methods)("%s", (_method, call, channelCall, extra) => {
    it.each([true, false])("returns the channel answer %s", async (success) => {
      channelCall.mockResolvedValue(success)

      const res = await call()

      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ success })
      expect(channelCall).toHaveBeenCalledWith({
        account: channelAccount,
        conversationId: "chat-ext-1",
        messageId: "ext-9",
        ...extra,
      })
    })

    it("needs inbox:edit", async () => {
      mocks.hasResourceActionForAuth.mockResolvedValue(false)

      const res = await call()

      expect(res.status).toBe(403)
      expect(await res.json()).toMatchObject({ permission: "inbox:edit" })
      expect(mocks.conversationFindFirst).not.toHaveBeenCalled()
    })

    it("does not react in a chat of another operator", async () => {
      mocks.assertConversationAccess.mockRejectedValue(new Error("Forbidden"))

      expect((await call()).status).toBe(403)
      expect(mocks.assertConversationAccess).toHaveBeenCalledWith(
        expect.objectContaining({ workspace: { id: "ws-1" } }),
        expect.objectContaining({ id: "conv-1" }),
        "inbox:edit_all"
      )
      expect(channelCall).not.toHaveBeenCalled()
    })

    it("returns 404 for a message of another workspace or chat", async () => {
      mocks.messageFindFirst.mockResolvedValue(null)

      const res = await call()

      expect(res.status).toBe(404)
      expect((await res.json()).error).toBe("Xabar kanalda topilmadi.")
      expect(mocks.messageFindFirst.mock.calls[0]?.[0].where).toEqual({
        id: "msg-1",
        workspaceId: "ws-1",
        conversationId: "conv-1",
        deletedAt: null,
      })
      expect(channelCall).not.toHaveBeenCalled()
    })

    it("reports a failed channel request", async () => {
      channelCall.mockRejectedValue(new Error("Kanal javob bermadi"))

      const res = await call()

      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error: "Kanal javob bermadi" })
    })
  })
})
