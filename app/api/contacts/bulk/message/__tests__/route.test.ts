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

  const validBody = { contactIds: ["contact-1"], text: "hello" }
  const key = { "Idempotency-Key": "batch-1000" }
  const storeKey = "idem:bulk-message:ws-1:user-1:batch-1000"

  async function send(body: Record<string, unknown> = validBody, headers: Record<string, string> = key) {
    const { POST } = await import("@/app/api/contacts/bulk/message/route")
    const response = await POST(buildRequest(body, headers))
    return { response, data: await response.json() }
  }

  it.each([
    ["an invalid CSRF token", 403, () => validateCsrfTokenMock.mockResolvedValue({ valid: false })],
    ["no session", 401, () => getAuthMock.mockResolvedValue(null)],
    [
      "no workspace",
      401,
      () => getAuthMock.mockResolvedValue({ user: { id: "user-1" } } as MockAuthContext),
    ],
    [
      "no membership",
      403,
      () => getAuthMock.mockResolvedValue({ user: { id: "user-1" }, workspace: { id: "ws-1" } } as MockAuthContext),
    ],
    [
      "no contacts:view_all permission",
      403,
      () => hasPermissionForAuthMock.mockImplementation(async (_auth, permission) => permission === "inbox:create_all"),
    ],
  ])("rejects a request with %s before it claims the key", async (_label, status, arrange) => {
    arrange()

    const { response } = await send()

    expect(response.status).toBe(status)
    expect(redisSet).not.toHaveBeenCalled()
    expect(contactFindMany).not.toHaveBeenCalled()
  })

  it.each([
    ["no contacts", { ...validBody, contactIds: [] }],
    ["more than 100 contacts", { ...validBody, contactIds: Array.from({ length: 101 }, (_, i) => `c-${i}`) }],
    ["blank text", { ...validBody, text: "   " }],
    ["text over the limit", { ...validBody, text: "a".repeat(4097) }],
    ["an unknown provider", { ...validBody, provider: "fax" }],
    ["a malformed batchId", { ...validBody, batchId: "short" }],
  ])("rejects a body with %s", async (_label, body) => {
    const { response, data } = await send(body)

    expect(response.status).toBe(400)
    expect(data.error).toBe("Invalid body")
    expect(redisSet).not.toHaveBeenCalled()
  })

  it("rejects a body that is not JSON", async () => {
    const { POST } = await import("@/app/api/contacts/bulk/message/route")
    const response = await POST(
      new NextRequest("http://localhost:3000/api/contacts/bulk/message", { method: "POST", body: "{", headers: key })
    )

    expect(response.status).toBe(400)
    expect(redisSet).not.toHaveBeenCalled()
  })

  it.each(["short", "a".repeat(129), "batch 1000", "batch/1000"])("rejects the idempotency key %j", async (header) => {
    const { response } = await send(validBody, { "Idempotency-Key": header })

    expect(response.status).toBe(400)
    expect(redisSet).not.toHaveBeenCalled()
  })

  it("uses batchId when the header is blank", async () => {
    const { response, data } = await send({ ...validBody, batchId: "batch-from-body" }, { "Idempotency-Key": "  " })

    expect(response.status).toBe(202)
    expect(data.batchId).toBe("batch-from-body")
    expect(redisSet.mock.calls[0]).toEqual([
      "idem:bulk-message:ws-1:user-1:batch-from-body",
      JSON.stringify({ status: "processing" }),
      { nx: true, ex: 600 },
    ])
  })

  it("sends nothing while the idempotency store is down", async () => {
    redisSet.mockRejectedValueOnce(new Error("redis down"))

    const { response } = await send()

    expect(response.status).toBe(503)
    expect(contactFindMany).not.toHaveBeenCalled()
    expect(enqueueOutboundMessage).not.toHaveBeenCalled()
  })

  it.each([
    ["broken JSON", "{"],
    ["not an object", "42"],
    ["done without a result", JSON.stringify({ status: "done" })],
    ["an unknown status", JSON.stringify({ status: "lost" })],
  ])("never re-sends when the stored record is %s", async (_label, stored) => {
    redisStore.set(storeKey, stored)

    const { response, data } = await send()

    expect(response.status).toBe(409)
    expect(data.batchId).toBe("batch-1000")
    expect(enqueueOutboundMessage).not.toHaveBeenCalled()
  })

  it("never re-sends when the stored record cannot be read", async () => {
    redisStore.set(storeKey, JSON.stringify({ status: "processing" }))
    redisGet.mockRejectedValueOnce(new Error("redis down"))

    expect((await send()).response.status).toBe(409)
    expect(enqueueOutboundMessage).not.toHaveBeenCalled()
  })

  it("explains per contact why nothing was sent", async () => {
    contactFindMany.mockResolvedValue([
      { id: "c-none", conversations: [] },
      { id: "c-detached", conversations: [{ id: "conv-1", channelAccount: null }] },
      { id: "c-telegram", conversations: [{ id: "conv-2", channelAccount: { id: "a-2", provider: "telegram" } }] },
      { id: "c-sip", conversations: [{ id: "conv-3", channelAccount: { id: "a-3", provider: "sip" } }] },
    ])

    const { response, data } = await send({ ...validBody, provider: "sip" })

    expect(response.status).toBe(202)
    expect(data).toEqual({
      batchId: "batch-1000",
      successCount: 0,
      queuedCount: 0,
      errorCount: 4,
      total: 4,
      results: [
        { contactId: "c-none", success: false, queued: false, error: "No conversation found" },
        { contactId: "c-detached", success: false, queued: false, error: "No conversation found" },
        {
          contactId: "c-telegram",
          success: false,
          queued: false,
          error: "Provider mismatch: expected sip, got telegram",
        },
        { contactId: "c-sip", success: false, queued: false, error: "Unsupported provider: sip" },
      ],
    })
    expect(transactionMock).not.toHaveBeenCalled()
    expect(invalidateConversationsCache).not.toHaveBeenCalled()
  })

  it("looks repeated contacts up once, inside the workspace only", async () => {
    await send({ ...validBody, contactIds: ["contact-1", "contact-1", " contact-2 "] })

    expect(contactFindMany.mock.calls[0]?.[0].where).toEqual({
      id: { in: ["contact-1", "contact-2"] },
      workspaceId: "ws-1",
      deletedAt: null,
    })
  })

  it("never picks a deleted or blocked chat, and moves only a chat of this workspace up", async () => {
    await send()

    expect(contactFindMany.mock.calls[0]?.[0].select.conversations).toMatchObject({
      where: { deletedAt: null, blockedAt: null },
      orderBy: { lastMessageAt: "desc" },
      take: 1,
    })
    expect(conversationUpdateMany.mock.calls).toEqual([
      [{ where: { id: "conv-1", workspaceId: "ws-1" }, data: { lastMessageAt: new Date("2026-10-02T10:00:00.000Z") } }],
    ])
  })

  describe("partial failures", () => {
    beforeEach(() => {
      contactFindMany.mockResolvedValue([
        { id: "contact-1", conversations: [{ id: "conv-1", channelAccount: { id: "a-1", provider: "telegram" } }] },
        { id: "contact-2", conversations: [{ id: "conv-2", channelAccount: { id: "a-2", provider: "whatsapp" } }] },
      ])
    })

    it.each([
      ["and marks it as failed", () => messageUpdate.mockResolvedValue({})],
      ["even if it cannot be marked as failed", () => messageUpdate.mockRejectedValue(new Error("db down"))],
    ])("reports a message that did not reach the queue %s", async (_label, arrange) => {
      arrange()
      enqueueOutboundMessage.mockRejectedValueOnce(new Error("queue down"))

      const { response, data } = await send()

      expect(response.status).toBe(202)
      expect(messageUpdate).toHaveBeenCalledWith({ where: { id: "msg-1" }, data: { status: "failed" } })
      expect(data).toMatchObject({ successCount: 1, queuedCount: 1, errorCount: 1, total: 2 })
      expect(data.results).toEqual([
        {
          contactId: "contact-1",
          success: false,
          queued: false,
          error: "Failed to enqueue message",
          messageId: "msg-1",
          conversationId: "conv-1",
        },
        { contactId: "contact-2", success: true, queued: true, messageId: "msg-2", conversationId: "conv-2" },
      ])
    })

    // Navbatga qo'yilgan xabar uchun xato qaytsa, mijoz qayta yuboradi va dublikat chiqadi
    it("still reports success when the work after queueing fails", async () => {
      conversationUpdateMany.mockRejectedValue(new Error("db down"))
      invalidateConversationsCache.mockRejectedValue(new Error("cache down"))
      redisSet.mockResolvedValueOnce("OK").mockRejectedValueOnce(new Error("redis down"))

      const { response, data } = await send()

      expect(response.status).toBe(202)
      expect(data).toMatchObject({ queuedCount: 2, errorCount: 0 })
      expect(redisDel).not.toHaveBeenCalled()
    })

    it("frees the key when nothing was queued, so the same key can be retried", async () => {
      contactFindMany.mockRejectedValueOnce(new Error("db down"))

      const failed = await send()
      expect(failed.response.status).toBe(500)
      expect(redisStore.has(storeKey)).toBe(false)

      const retried = await send()
      expect(retried.response.status).toBe(202)
      expect(enqueueOutboundMessage).toHaveBeenCalledTimes(2)
    })

    it("returns 500 even if the key cannot be freed", async () => {
      contactFindMany.mockRejectedValueOnce(new Error("db down"))
      redisDel.mockRejectedValueOnce(new Error("redis down"))

      expect((await send()).response.status).toBe(500)
    })
  })
})
