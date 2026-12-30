import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { Provider } from "@prisma/client"

import { POST } from "../route"

const {
  getAuth,
  validateCsrfToken,
  isMutatingMethod,
  hasPermissionForAuth,
  hasResourceActionForAuth,
  invalidateConversationsCache,
  broadcastRealtime,
  enqueueOutboundMessage,
  getAppUrlBaseForInternalFetch,
  txMessageCreate,
  transactionMock,
  conversationFindFirst,
  conversationUpdate,
  messageFindMany,
  emitEvent,
  markTelegramChatRead,
} = vi.hoisted(() => ({
  getAuth: vi.fn(),
  validateCsrfToken: vi.fn(),
  isMutatingMethod: vi.fn(),
  hasPermissionForAuth: vi.fn(),
  hasResourceActionForAuth: vi.fn(),
  invalidateConversationsCache: vi.fn(),
  broadcastRealtime: vi.fn(),
  enqueueOutboundMessage: vi.fn(),
  getAppUrlBaseForInternalFetch: vi.fn(),
  txMessageCreate: vi.fn(),
  transactionMock: vi.fn(),
  conversationFindFirst: vi.fn(),
  conversationUpdate: vi.fn(),
  messageFindMany: vi.fn(),
  emitEvent: vi.fn(),
  markTelegramChatRead: vi.fn(async () => undefined),
}))

vi.mock("@/lib/server/telegram/messaging/sender", () => ({ markTelegramChatRead }))

vi.mock("@/lib/server/events", () => ({
  emitEvent,
}))

vi.mock("@/lib/server/auth", () => ({
  getAuth,
}))

vi.mock("@/lib/server/csrf", () => ({
  validateCsrfToken,
  isMutatingMethod,
}))

vi.mock("@/lib/server/permissions", () => ({
  hasPermissionForAuth,
  hasResourceActionForAuth,
}))

vi.mock("@/lib/server/cache/workspace-cache", () => ({
  invalidateConversationsCache,
}))

vi.mock("@/lib/server/realtime", () => ({
  broadcastRealtime,
}))

vi.mock("@/lib/server/outbound", () => ({
  enqueueOutboundMessage,
}))

vi.mock("@/lib/server/app-url", () => ({
  getAppUrlBaseForInternalFetch,
}))

vi.mock("@/lib/server/logger", () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    $transaction: transactionMock,
    conversation: {
      findFirst: conversationFindFirst,
      update: conversationUpdate,
    },
    message: {
      findMany: messageFindMany,
    },
  },
  getIsolatedPrisma: vi.fn(() => ({})),
  runWithDbRequestScope: vi.fn(async (_scope: { workspaceId: string }, fn: () => Promise<Response>) => fn()),
}))

interface AuthContextMock {
  user: { id: string }
  workspace: { id: string }
  membership: { workspaceId: string; userId: string }
}

interface ConversationLookupRecord {
  id: string
  assignedUserId: string | null
  firstResponseAt: Date | null
  channelAccount: {
    provider: Provider
    userId: string
  }
}

interface CreatedMessageRecord {
  id: string
  direction: "out"
  text: string
  mediaUrl: string | null
  mediaType: string | null
  mediaGroupId: string | null
  status: "pending" | "sent" | "read" | "failed"
  createdAt: Date
  externalMessageId: string | null
  callType: null
  callDurationSeconds: null
}

describe("POST /api/inbox/conversations/[id]/messages", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv("R2_PUBLIC_DOMAIN", "https://cdn.example.com")

    getAuth.mockResolvedValue({
      user: { id: "user-1" },
      workspace: { id: "ws-1" },
      membership: { workspaceId: "ws-1", userId: "user-1" },
    } satisfies AuthContextMock)

    validateCsrfToken.mockResolvedValue({ valid: true })
    isMutatingMethod.mockReturnValue(true)
    hasResourceActionForAuth.mockResolvedValue(true)
    hasPermissionForAuth.mockResolvedValue(true)
    invalidateConversationsCache.mockResolvedValue(undefined)
    broadcastRealtime.mockResolvedValue(undefined)
    enqueueOutboundMessage.mockResolvedValue(undefined)
    getAppUrlBaseForInternalFetch.mockReturnValue(null)

    conversationFindFirst.mockResolvedValue({
      id: "conv-1",
      assignedUserId: "user-1",
      firstResponseAt: null,
      channelAccount: {
        provider: Provider.telegram,
        userId: "user-1",
      },
    } satisfies ConversationLookupRecord)

    conversationUpdate.mockResolvedValue(undefined)

    const createdMessages: CreatedMessageRecord[] = [
      {
        id: "msg-1",
        direction: "out",
        text: "Salom",
        mediaUrl: "https://cdn.example.com/uploads/ws-1/1.jpg",
        mediaType: "image/jpeg",
        mediaGroupId: "group-1",
        status: "pending",
        createdAt: new Date("2026-03-09T10:00:00.000Z"),
        externalMessageId: null,
        callType: null,
        callDurationSeconds: null,
      },
      {
        id: "msg-2",
        direction: "out",
        text: "",
        mediaUrl: "https://cdn.example.com/uploads/ws-1/2.jpg",
        mediaType: "image/jpeg",
        mediaGroupId: "group-1",
        status: "pending",
        createdAt: new Date("2026-03-09T10:00:01.000Z"),
        externalMessageId: null,
        callType: null,
        callDurationSeconds: null,
      },
    ]

    let createIndex = 0
    txMessageCreate.mockImplementation(async () => createdMessages[createIndex++] ?? createdMessages[1])
    messageFindMany.mockResolvedValue(createdMessages)

    transactionMock.mockImplementation(
      async (
        callback: (tx: {
          message: {
            create: typeof txMessageCreate
          }
        }) => Promise<CreatedMessageRecord[]>
      ) =>
        callback({
          message: {
            create: txMessageCreate,
          },
        })
    )
  })

  it.each([
    [Provider.telegram, 2, 1],
    [Provider.telegram, 0, 0],
    [Provider.whatsapp, 2, 0],
  ])("a reply marks an unread Telegram chat as read on Telegram: %s, unread %i", async (provider, unreadCount, calls) => {
    conversationFindFirst.mockResolvedValue({
      id: "conv-1",
      externalChatId: "42",
      unreadCount,
      assignedUserId: "user-1",
      firstResponseAt: null,
      channelAccount: { id: "acc-1", provider, userId: "user-1" },
    })
    const request = new NextRequest("http://localhost:3000/api/inbox/conversations/conv-1/messages", {
      method: "POST",
      body: JSON.stringify({ text: "Salom" }),
    })

    expect((await POST(request, { params: Promise.resolve({ id: "conv-1" }) })).status).toBe(200)
    expect(markTelegramChatRead).toHaveBeenCalledTimes(calls)
    if (calls) expect(markTelegramChatRead).toHaveBeenCalledWith("acc-1", "42", "ws-1")
  })

  it("broadcasts every created attachment as realtime items", async () => {
    const request = new NextRequest("http://localhost:3000/api/inbox/conversations/conv-1/messages", {
      method: "POST",
      body: JSON.stringify({
        text: "Salom",
        attachments: [
          {
            url: "https://cdn.example.com/uploads/ws-1/1.jpg",
            mediaType: "image/jpeg",
            fileName: "1.jpg",
          },
          {
            url: "https://cdn.example.com/uploads/ws-1/2.jpg",
            mediaType: "image/jpeg",
            fileName: "2.jpg",
          },
        ],
      }),
    })

    const response = await POST(request, { params: Promise.resolve({ id: "conv-1" }) })
    const payload = await response.json()

    expect(response.status).toBe(200)
    expect(payload.messages).toHaveLength(2)
    expect(broadcastRealtime).toHaveBeenNthCalledWith(1, "ws-1", {
      type: "message.created",
      payload: {
        items: [
          {
            conversationId: "conv-1",
            messageId: "msg-1",
            message: expect.objectContaining({ id: "msg-1" }),
          },
          {
            conversationId: "conv-1",
            messageId: "msg-2",
            message: expect.objectContaining({ id: "msg-2" }),
          },
        ],
      },
    })
    expect(broadcastRealtime).toHaveBeenNthCalledWith(2, "ws-1", {
      type: "conversation_updated",
      payload: {
        conversationId: "conv-1",
        unreadCount: 0,
      },
    })
    expect(enqueueOutboundMessage).toHaveBeenCalledTimes(2)
  })

  it.each([
    ["text over the limit", { text: "a".repeat(4097) }, "4096"],
    [
      "too many files",
      {
        attachments: Array.from({ length: 11 }, () => ({
          url: "https://cdn.example.com/uploads/ws-1/x.jpg",
          mediaType: "image/jpeg",
        })),
      },
      "10 ta fayl",
    ],
  ])("explains why the message was rejected (%s)", async (_label, body, reason) => {
    const request = new NextRequest("http://localhost:3000/api/inbox/conversations/conv-1/messages", {
      method: "POST",
      body: JSON.stringify(body),
    })

    const response = await POST(request, { params: Promise.resolve({ id: "conv-1" }) })

    expect(response.status).toBe(400)
    expect((await response.json()).error).toContain(reason)
    expect(txMessageCreate).not.toHaveBeenCalled()
  })

  it.each([
    ["foreign host", "https://169.254.169.254/latest/meta-data"],
    ["internal host", "http://localhost:6379/uploads/ws-1/x.jpg"],
    ["other workspace prefix", "https://cdn.example.com/uploads/ws-2/secret.jpg"],
    ["path traversal", "https://cdn.example.com/uploads/ws-1/%2E%2E/ws-2/secret.jpg"],
  ])("rejects attachment URLs outside our storage (%s)", async (_label, url) => {
    const request = new NextRequest("http://localhost:3000/api/inbox/conversations/conv-1/messages", {
      method: "POST",
      body: JSON.stringify({
        text: "Salom",
        attachments: [{ url, mediaType: "image/jpeg", fileName: "x.jpg" }],
      }),
    })

    const response = await POST(request, { params: Promise.resolve({ id: "conv-1" }) })

    expect(response.status).toBe(400)
    expect(txMessageCreate).not.toHaveBeenCalled()
    expect(enqueueOutboundMessage).not.toHaveBeenCalled()
  })
})
