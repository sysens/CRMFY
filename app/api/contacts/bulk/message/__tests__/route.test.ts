import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

type MockAuthContext = {
  workspace: { id: string }
  membership: { workspaceId: string; userId: string; role: "admin" | "custom"; branchId: null }
  user: { id: string }
}

const {
  validateCsrfTokenMock,
  getAuthMock,
  hasPermissionForAuthMock,
  contactFindMany,
  messageCreate,
  messageUpdate,
  conversationUpdateMany,
  transactionMock,
  enqueueOutboundMessage,
  invalidateConversationsCache,
  redisStore,
  redisSet,
  redisGet,
  redisDel,
} = vi.hoisted(() => {
  const store = new Map<string, string>()
  return {
    validateCsrfTokenMock: vi.fn(),
    getAuthMock: vi.fn<() => Promise<MockAuthContext | null>>(),
    hasPermissionForAuthMock: vi.fn<(auth: MockAuthContext, permission: string) => Promise<boolean>>(),
    contactFindMany: vi.fn(),
    messageCreate: vi.fn(),
    messageUpdate: vi.fn(),
    conversationUpdateMany: vi.fn(),
    transactionMock: vi.fn(),
    enqueueOutboundMessage: vi.fn(),
    invalidateConversationsCache: vi.fn(),
    redisStore: store,
    redisSet: vi.fn(async (key: string, value: string, options?: { nx?: boolean }) => {
      if (options?.nx && store.has(key)) return null
      store.set(key, value)
      return "OK"
    }),
    redisGet: vi.fn(async (key: string) => store.get(key) ?? null),
    redisDel: vi.fn(async (key: string) => (store.delete(key) ? 1 : 0)),
  }
})

vi.mock("@/lib/server/csrf", () => ({
  validateCsrfToken: validateCsrfTokenMock,
}))

vi.mock("@/lib/server/auth", () => ({
  getAuth: getAuthMock,
}))

vi.mock("@/lib/server/permissions", () => ({
  hasPermissionForAuth: hasPermissionForAuthMock,
}))

vi.mock("@/lib/server/outbound", () => ({
  enqueueOutboundMessage,
}))

vi.mock("@/lib/server/cache/workspace-cache", () => ({
  invalidateConversationsCache,
}))

vi.mock("@/lib/server/redis", () => ({
  redis: {
    set: redisSet,
    get: redisGet,
    del: redisDel,
  },
}))

vi.mock("@/lib/server/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    contact: {
      findMany: contactFindMany,
    },
    message: {
      create: messageCreate,
      update: messageUpdate,
    },
    conversation: {
      updateMany: conversationUpdateMany,
    },
    $transaction: transactionMock,
  },
}))

function buildRequest(body: Record<string, unknown>, headers: Record<string, string> = {}) {
  return new NextRequest("http://localhost:3000/api/contacts/bulk/message", {
    method: "POST",
    body: JSON.stringify(body),
    headers: {
      "content-type": "application/json",
      ...headers,
    },
  })
}

describe("bulk contacts message route", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    redisStore.clear()
    validateCsrfTokenMock.mockResolvedValue({ valid: true })
    getAuthMock.mockResolvedValue({
      workspace: { id: "ws-1" },
      membership: { workspaceId: "ws-1", userId: "user-1", role: "admin", branchId: null },
      user: { id: "user-1" },
    })
    hasPermissionForAuthMock.mockResolvedValue(true)
    transactionMock.mockImplementation(async (operations: Array<Promise<unknown>>) => Promise.all(operations))
    let messageIndex = 0
    messageCreate.mockImplementation(async ({ data }: { data: { conversationId: string } }) => ({
      id: `msg-${++messageIndex}`,
      conversationId: data.conversationId,
      createdAt: new Date("2026-10-02T10:00:00.000Z"),
    }))
    conversationUpdateMany.mockResolvedValue({ count: 1 })
    enqueueOutboundMessage.mockResolvedValue(undefined)
    invalidateConversationsCache.mockResolvedValue(undefined)
    contactFindMany.mockResolvedValue([
      {
        id: "contact-1",
        conversations: [{ id: "conv-1", channelAccount: { id: "acc-ig", provider: "instagram" } }],
      },
      {
        id: "contact-2",
        conversations: [],
      },
    ])
  })

  it("requires inbox:create_all permission", async () => {
    hasPermissionForAuthMock.mockImplementation(async (_auth, permission) => {
      return permission === "contacts:view_all"
    })

    const { POST } = await import("@/app/api/contacts/bulk/message/route")
    const response = await POST(buildRequest({ contactIds: ["contact-1"], text: "hello" }))
    const data = await response.json()

    expect(response.status).toBe(403)
    expect(data.error).toContain("inbox:create_all")
  })

  it("requires an idempotency key", async () => {
    const { POST } = await import("@/app/api/contacts/bulk/message/route")
    const response = await POST(buildRequest({ contactIds: ["contact-1"], text: "hello" }))

    expect(response.status).toBe(400)
    expect(contactFindMany).not.toHaveBeenCalled()
    expect(enqueueOutboundMessage).not.toHaveBeenCalled()
  })

  it("creates pending messages and enqueues them instead of sending synchronously", async () => {
    const { POST } = await import("@/app/api/contacts/bulk/message/route")
    const response = await POST(
      buildRequest({ contactIds: ["contact-1", "contact-2"], text: "hello" }, { "Idempotency-Key": "batch-0001" })
    )
    const data = await response.json()

    expect(response.status).toBe(202)
    expect(messageCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ conversationId: "conv-1", status: "pending", direction: "out" }),
      })
    )
    // Zernio/Meta tanlovi outbound navbatining yagona yo'lida (isZernioInboxAccount) bajariladi.
    expect(enqueueOutboundMessage).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      conversationId: "conv-1",
      messageId: "msg-1",
    })
    expect(data).toMatchObject({ batchId: "batch-0001", queuedCount: 1, errorCount: 1, total: 2 })
  })

  it("replays the stored result for a repeated idempotency key without re-sending", async () => {
    const { POST } = await import("@/app/api/contacts/bulk/message/route")
    const first = await POST(
      buildRequest({ contactIds: ["contact-1"], text: "hello" }, { "Idempotency-Key": "batch-0002" })
    )
    const firstData = await first.json()

    const second = await POST(
      buildRequest({ contactIds: ["contact-1"], text: "hello" }, { "Idempotency-Key": "batch-0002" })
    )
    const secondData = await second.json()

    expect(second.status).toBe(202)
    expect(second.headers.get("Idempotent-Replayed")).toBe("true")
    expect(secondData).toEqual(firstData)
    expect(enqueueOutboundMessage).toHaveBeenCalledTimes(1)
  })

  it("rejects a concurrent request with the same key while it is still processing", async () => {
    redisStore.set("idem:bulk-message:ws-1:user-1:batch-0003", JSON.stringify({ status: "processing" }))
    const { POST } = await import("@/app/api/contacts/bulk/message/route")
    const response = await POST(
      buildRequest({ contactIds: ["contact-1"], text: "hello" }, { "Idempotency-Key": "batch-0003" })
    )

    expect(response.status).toBe(409)
    expect(enqueueOutboundMessage).not.toHaveBeenCalled()
  })
})
