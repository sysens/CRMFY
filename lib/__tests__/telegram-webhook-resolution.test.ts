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

describe("telegram webhook resolution", () => {
  const originalSecret = process.env.TELEGRAM_WEBHOOK_SECRET

  beforeEach(() => {
    vi.clearAllMocks()
    process.env.TELEGRAM_WEBHOOK_SECRET = "secret"
    rateLimit.mockResolvedValue({ isAllowed: true })
    findContactIdentities.mockResolvedValue([])
    findConversations.mockResolvedValue([])
    findFirstChannelAccount.mockResolvedValue(null)
    findManyChannelAccounts.mockResolvedValue([])
    safeParse.mockReturnValue({
      success: true,
      data: {
        update_id: 1,
        message: {
          message_id: 10,
          date: 1,
          chat: {
            id: 12345,
            username: "alice",
          },
        },
      },
    })
    createWebhookIdempotency.mockResolvedValue({ id: "idem-1" })
    findOrCreateContact.mockResolvedValue("contact-1")
    saveIncomingMessage.mockResolvedValue({
      conversationId: "conversation-1",
      messageId: "message-1",
    })
    isDuplicateError.mockReturnValue(false)
  })

  afterEach(() => {
    if (originalSecret) {
      process.env.TELEGRAM_WEBHOOK_SECRET = originalSecret
      return
    }

    delete process.env.TELEGRAM_WEBHOOK_SECRET
  })

  it("ignores forged payload hints and resolves the single active telegram account", async () => {
    findManyChannelAccounts.mockResolvedValueOnce([
      {
        id: "account-1",
        workspaceId: "ws-1",
        userId: "user-1",
      },
    ])
    findFirstChannelAccount.mockResolvedValueOnce({
      userId: "user-1",
      members: [],
    })

    const { POST } = await import("@/app/api/public/telegram/webhook/[secret]/route")

    const response = await POST(
      new NextRequest("http://localhost:3000/api/public/telegram/webhook/secret", {
        method: "POST",
        body: JSON.stringify({
          channelAccountId: "account-1",
          workspaceId: "ws-1",
          update_id: 1,
          message: {
            message_id: 10,
            date: 1,
            chat: { id: 12345, username: "alice" },
          },
        }),
      }),
      { params: Promise.resolve({ secret: "secret" }) }
    )

    expect(response.status).toBe(200)
    expect(findManyChannelAccounts).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          provider: "telegram",
        }),
      })
    )
    expect(findFirstChannelAccount).toHaveBeenCalledWith({
      where: {
        id: "account-1",
        workspaceId: "ws-1",
        provider: "telegram",
      },
      select: {
        userId: true,
        members: {
          orderBy: {
            createdAt: "asc",
          },
          select: {
            userId: true,
          },
          take: 2,
        },
      },
    })
    expect(findOrCreateContact).toHaveBeenCalledWith("ws-1", "12345", "alice", "alice", "user-1")
  })

  it("captures ambiguous first-contact messages instead of binding them to the wrong workspace", async () => {
    findContactIdentities.mockResolvedValueOnce([])
    findConversations.mockResolvedValueOnce([])
    findManyChannelAccounts.mockResolvedValueOnce([
      { id: "account-1", workspaceId: "ws-1", userId: "user-1" },
      { id: "account-2", workspaceId: "ws-2", userId: "user-2" },
    ])

    const { POST } = await import("@/app/api/public/telegram/webhook/[secret]/route")

    const response = await POST(
      new NextRequest("http://localhost:3000/api/public/telegram/webhook/secret", {
        method: "POST",
        body: JSON.stringify({
          update_id: 1,
          message: {
            message_id: 10,
            date: 1,
            chat: { id: 12345, username: "alice" },
          },
        }),
      }),
      { params: Promise.resolve({ secret: "secret" }) }
    )

    expect(response.status).toBe(200)
    expect(captureError).toHaveBeenCalled()
    expect(createWebhookIdempotency).not.toHaveBeenCalled()
  })
})
