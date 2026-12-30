import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const findContactIdentities = vi.fn()
const findConversations = vi.fn()
const findFirstChannelAccount = vi.fn()
const findManyChannelAccounts = vi.fn()
const createWebhookIdempotency = vi.fn()
const deleteWebhookIdempotency = vi.fn()
const captureError = vi.fn()
const rateLimit = vi.fn()
const safeParse = vi.fn()
const findOrCreateContact = vi.fn()
const saveIncomingMessage = vi.fn()
const recordWebhookLog = vi.fn()
const isDuplicateError = vi.fn()

vi.mock("@/lib/server/db", () => ({
  prisma: {
    contactIdentity: {
      findMany: findContactIdentities,
    },
    conversation: {
      findMany: findConversations,
    },
    channelAccount: {
      findFirst: findFirstChannelAccount,
      findMany: findManyChannelAccounts,
    },
    webhookIdempotency: {
      create: createWebhookIdempotency,
      delete: deleteWebhookIdempotency,
    },
  },
}))

vi.mock("@/lib/server/rate-limit", () => ({
  rateLimit,
  getIP: vi.fn(() => "127.0.0.1"),
  resolveRateLimitOnError: vi.fn((strategy: 'allow' | 'deny' | 'memory-fallback') => strategy),
}))

vi.mock("@/lib/server/monitoring", () => ({
  captureError,
}))

vi.mock("@/lib/server/services/telegram.service", () => ({
  telegramUpdateSchema: {
    safeParse,
  },
  isDuplicateError,
  recordWebhookLog,
  findOrCreateContact,
  saveIncomingMessage,
  getMediaInfo: vi.fn(),
}))

const BOT_ACCOUNT_FILTER = {
  provider: "telegram",
  status: { in: ["connected", "active"] },
  telegramSession: { is: null },
  credentials: { path: ["accountType"], equals: "bot" },
}

const updatePayload = {
  update_id: 1,
  message: {
    message_id: 10,
    date: 1,
    chat: { id: 12345, username: "alice" },
  },
}

function buildRequest(options: { secret?: string; headers?: Record<string, string>; body?: string } = {}) {
  const secret = options.secret ?? "secret"
  return new NextRequest(`http://localhost:3000/api/public/telegram/webhook/${secret}`, {
    method: "POST",
    headers: options.headers,
    body: options.body ?? JSON.stringify(updatePayload),
  })
}

async function callWebhook(options: { secret?: string; headers?: Record<string, string>; body?: string } = {}) {
  const { POST } = await import("@/app/api/public/telegram/webhook/[secret]/route")
  return POST(buildRequest(options), { params: Promise.resolve({ secret: options.secret ?? "secret" }) })
}

describe("telegram webhook resolution", () => {
  const originalEnv = {
    secret: process.env.TELEGRAM_WEBHOOK_SECRET,
    secretToken: process.env.TELEGRAM_WEBHOOK_SECRET_TOKEN,
    boundAccount: process.env.TELEGRAM_WEBHOOK_CHANNEL_ACCOUNT_ID,
  }

  beforeEach(() => {
    vi.clearAllMocks()
    process.env.TELEGRAM_WEBHOOK_SECRET = "secret"
    delete process.env.TELEGRAM_WEBHOOK_SECRET_TOKEN
    delete process.env.TELEGRAM_WEBHOOK_CHANNEL_ACCOUNT_ID
    rateLimit.mockResolvedValue({ isAllowed: true })
    findContactIdentities.mockResolvedValue([])
    findConversations.mockResolvedValue([])
    findFirstChannelAccount.mockResolvedValue(null)
    findManyChannelAccounts.mockResolvedValue([])
    safeParse.mockReturnValue({ success: true, data: updatePayload })
    createWebhookIdempotency.mockResolvedValue({ id: "idem-1" })
    findOrCreateContact.mockResolvedValue("contact-1")
    saveIncomingMessage.mockResolvedValue({
      conversationId: "conversation-1",
      messageId: "message-1",
    })
    isDuplicateError.mockReturnValue(false)
  })

  afterEach(() => {
    const restore = (key: string, value: string | undefined) => {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    restore("TELEGRAM_WEBHOOK_SECRET", originalEnv.secret)
    restore("TELEGRAM_WEBHOOK_SECRET_TOKEN", originalEnv.secretToken)
    restore("TELEGRAM_WEBHOOK_CHANNEL_ACCOUNT_ID", originalEnv.boundAccount)
  })

  it("rejects a wrong path secret", async () => {
    const response = await callWebhook({ secret: "wrong" })
    expect(response.status).toBe(404)
    expect(safeParse).not.toHaveBeenCalled()
  })

  it("does not bind an unknown chat to the only active account (no cross-tenant fallback)", async () => {
    findManyChannelAccounts.mockResolvedValue([{ id: "account-1", workspaceId: "ws-1", userId: "user-1" }])

    const response = await callWebhook({
      body: JSON.stringify({ channelAccountId: "account-1", workspaceId: "ws-1", ...updatePayload }),
    })

    expect(response.status).toBe(200)
    expect(findManyChannelAccounts).not.toHaveBeenCalled()
    expect(createWebhookIdempotency).not.toHaveBeenCalled()
    expect(findOrCreateContact).not.toHaveBeenCalled()
    expect(saveIncomingMessage).not.toHaveBeenCalled()
  })

  it.each([
    { type: "supergroup", saved: 0 },
    { type: "private", saved: 1 },
  ])("saves $saved messages from a $type chat", async ({ type, saved }) => {
    const { message } = updatePayload
    safeParse.mockReturnValue({ success: true, data: { ...updatePayload, message: { ...message, chat: { ...message.chat, type } } } })
    findConversations.mockResolvedValue([{ workspaceId: "ws-1", channelAccountId: "account-1" }])
    findFirstChannelAccount.mockResolvedValue({ id: "account-1", workspaceId: "ws-1", userId: "user-1", members: [] })

    const response = await callWebhook()

    expect(response.status).toBe(200)
    expect(findOrCreateContact).toHaveBeenCalledTimes(saved)
    expect(saveIncomingMessage).toHaveBeenCalledTimes(saved)
  })

  it("resolves only bot accounts through an existing conversation", async () => {
    findConversations.mockResolvedValueOnce([{ workspaceId: "ws-1", channelAccountId: "account-1" }])
    findFirstChannelAccount
      .mockResolvedValueOnce({ id: "account-1", workspaceId: "ws-1", userId: "user-1" })
      .mockResolvedValueOnce({ userId: "user-1", members: [] })

    const response = await callWebhook()

    expect(response.status).toBe(200)
    expect(findConversations).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          externalChatId: "12345",
          channelAccount: BOT_ACCOUNT_FILTER,
        }),
      })
    )
    expect(findFirstChannelAccount).toHaveBeenNthCalledWith(1, {
      where: { ...BOT_ACCOUNT_FILTER, id: "account-1", workspaceId: "ws-1" },
      select: { id: true, workspaceId: true, userId: true },
    })
    expect(findOrCreateContact).toHaveBeenCalledWith("ws-1", "12345", "alice", "alice", "user-1")
    expect(saveIncomingMessage).toHaveBeenCalledWith(expect.objectContaining({ accountId: "account-1" }))
  })

  it.each([
    [{ first_name: "Alisher", last_name: "Valiyev", username: "alice" }, "Alisher Valiyev"],
    [{ username: "alice" }, "alice"],
    [{}, "Telegram 12345"],
  ])("names the contact by the real name first: %o", async (names, contactName) => {
    process.env.TELEGRAM_WEBHOOK_CHANNEL_ACCOUNT_ID = "bot-account"
    findFirstChannelAccount.mockResolvedValue({ id: "bot-account", workspaceId: "ws-1", userId: "user-1", members: [] })
    const chat = { id: 12345, ...names }
    safeParse.mockReturnValue({ success: true, data: { ...updatePayload, message: { ...updatePayload.message, chat } } })

    await callWebhook()

    expect(findOrCreateContact.mock.calls[0]?.[2]).toBe(contactName)
  })

  it("captures ambiguous multi-workspace chats instead of binding them to the wrong workspace", async () => {
    findContactIdentities.mockResolvedValueOnce([{ workspaceId: "ws-1" }, { workspaceId: "ws-2" }])

    const response = await callWebhook()

    expect(response.status).toBe(200)
    expect(captureError).toHaveBeenCalled()
    expect(createWebhookIdempotency).not.toHaveBeenCalled()
  })

  it("uses a configured webhook account binding strictly", async () => {
    process.env.TELEGRAM_WEBHOOK_CHANNEL_ACCOUNT_ID = "bot-account"
    findFirstChannelAccount.mockResolvedValueOnce(null)

    const response = await callWebhook()

    expect(response.status).toBe(200)
    expect(findFirstChannelAccount).toHaveBeenCalledWith({
      where: { ...BOT_ACCOUNT_FILTER, id: "bot-account" },
      select: { id: true, workspaceId: true, userId: true },
    })
    // Binding did not match an active bot account: no heuristic fallback.
    expect(findContactIdentities).not.toHaveBeenCalled()
    expect(findConversations).not.toHaveBeenCalled()
    expect(createWebhookIdempotency).not.toHaveBeenCalled()
  })

  it("requires a matching X-Telegram-Bot-Api-Secret-Token when configured", async () => {
    process.env.TELEGRAM_WEBHOOK_SECRET_TOKEN = "header-token"

    const missing = await callWebhook()
    expect(missing.status).toBe(401)

    const wrong = await callWebhook({ headers: { "X-Telegram-Bot-Api-Secret-Token": "nope" } })
    expect(wrong.status).toBe(401)
    expect(safeParse).not.toHaveBeenCalled()

    const valid = await callWebhook({ headers: { "X-Telegram-Bot-Api-Secret-Token": "header-token" } })
    expect(valid.status).toBe(200)
    expect(safeParse).toHaveBeenCalled()
  })

  it("enforces the body size limit on the actual bytes", async () => {
    const response = await callWebhook({ body: "x".repeat(200 * 1024) })
    expect(response.status).toBe(413)
    expect(safeParse).not.toHaveBeenCalled()
  })
})
