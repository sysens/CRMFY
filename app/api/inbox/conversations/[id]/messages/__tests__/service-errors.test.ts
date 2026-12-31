import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  hasResourceActionForAuth: vi.fn(),
  listMessages: vi.fn(),
  sendMessage: vi.fn(),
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
vi.mock("@/lib/server/services/conversation-message.service", () => ({
  conversationMessageService: { listMessages: mocks.listMessages, sendMessage: mocks.sendMessage },
}))
vi.mock("@/lib/server/logger", () => ({
  logger: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}))
vi.mock("@/lib/server/db", () => ({
  prisma: {},
  getIsolatedPrisma: vi.fn(() => ({})),
  runWithDbRequestScope: vi.fn(async (_scope: unknown, fn: () => Promise<Response>) => fn()),
}))

import { GET, POST } from "../route"

const URL_BASE = "http://localhost:3000/api/inbox/conversations/conv-1/messages"
const context = { params: Promise.resolve({ id: "conv-1" }) }
const authMatcher = expect.objectContaining({ workspace: { id: "ws-1" } })

const list = (query = "") => GET(new NextRequest(`${URL_BASE}${query}`), context)
const send = (body: unknown) =>
  POST(
    new NextRequest(URL_BASE, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }),
    context
  )

/** Prisma xatosi so'rov matnini ichida olib yuradi */
function prismaError(): Error {
  return Object.assign(new Error("Invalid `prisma.message.findMany()` invocation: column secret_column"), {
    name: "PrismaClientValidationError",
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv("R2_PUBLIC_DOMAIN", "https://cdn.example.com")
  mocks.hasResourceActionForAuth.mockResolvedValue(true)
  mocks.listMessages.mockResolvedValue({ messages: [{ id: "msg-1" }], nextCursor: "msg-1" })
  mocks.sendMessage.mockResolvedValue({ messages: [{ id: "msg-2" }] })
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("GET /api/inbox/conversations/[id]/messages", () => {
  it("denies users without inbox:view before reading any message", async () => {
    mocks.hasResourceActionForAuth.mockResolvedValue(false)

    const res = await list()

    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ permission: "inbox:view" })
    expect(mocks.hasResourceActionForAuth).toHaveBeenCalledWith(authMatcher, "inbox", "view")
    expect(mocks.listMessages).not.toHaveBeenCalled()
  })

  it.each([
    ["", 50],
    ["?limit=10", 10],
    ["?limit=2.9", 2],
    ["?limit=100", 100],
    ["?limit=101", 100],
    ["?limit=0", 50],
    ["?limit=0.5", 50],
    ["?limit=-5", 50],
    ["?limit=abc", 50],
    ["?limit=Infinity", 50],
  ])("reads the page size from %j as %i", async (query, limit) => {
    const res = await list(query)

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ messages: [{ id: "msg-1" }], nextCursor: "msg-1" })
    expect(mocks.listMessages).toHaveBeenCalledWith(authMatcher, "conv-1", limit, undefined, false)
  })

  it("passes the cursor on", async () => {
    await list("?limit=20&cursor=msg-9")

    expect(mocks.listMessages).toHaveBeenCalledWith(authMatcher, "conv-1", 20, "msg-9", false)
  })

  it("asks only for photos and videos", async () => {
    await list("?media&limit=30")

    expect(mocks.listMessages).toHaveBeenCalledWith(authMatcher, "conv-1", 30, undefined, true)
  })

  it.each([
    ["a missing chat", new Error("Conversation not found"), 404, "Chat topilmadi. U o'chirilgan bo'lishi mumkin."],
    ["a chat of another operator", new Error("Forbidden"), 403, "Bu chatga ruxsatingiz yo'q."],
    ["an unexpected failure", new Error("Kesh ishlamayapti"), 500, "Kesh ishlamayapti"],
    ["a database error, without its query text", prismaError(), 500, "Server xatosi"],
  ])("answers for %s", async (_label, error, status, message) => {
    mocks.listMessages.mockRejectedValue(error)

    const res = await list()

    expect(res.status).toBe(status)
    expect((await res.json()).error).toBe(message)
  })
})

describe("POST /api/inbox/conversations/[id]/messages", () => {
  it("denies users without inbox:create", async () => {
    mocks.hasResourceActionForAuth.mockResolvedValue(false)

    const res = await send({ text: "Salom" })

    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ permission: "inbox:create" })
    expect(mocks.hasResourceActionForAuth).toHaveBeenCalledWith(authMatcher, "inbox", "create")
    expect(mocks.sendMessage).not.toHaveBeenCalled()
  })

  it.each([
    ["broken JSON", "{"],
    ["an empty message", {}],
    ["only spaces", { text: "   ", attachments: [] }],
    ["an attachment that is not a URL", { attachments: [{ url: "x.jpg", mediaType: "image/jpeg" }] }],
    [
      "a file name over the limit",
      {
        attachments: [
          { url: "https://cdn.example.com/uploads/ws-1/x.jpg", mediaType: "image/jpeg", fileName: "a".repeat(256) },
        ],
      },
    ],
  ])("rejects %s with the general reason", async (_label, body) => {
    const res = await send(body)

    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe("Maydonlar noto'g'ri to'ldirilgan.")
    expect(mocks.sendMessage).not.toHaveBeenCalled()
  })

  it("rejects every attachment while the storage domain is not configured", async () => {
    vi.stubEnv("R2_PUBLIC_DOMAIN", "")

    const res = await send({
      attachments: [{ url: "https://cdn.example.com/uploads/ws-1/x.jpg", mediaType: "image/jpeg" }],
    })

    expect(res.status).toBe(400)
    expect(mocks.sendMessage).not.toHaveBeenCalled()
  })

  it("sends the trimmed text with the storage URL of each attachment", async () => {
    const res = await send({
      text: "  Salom  ",
      attachments: [{ url: "https://bucket.r2.dev/uploads/ws-1/x.jpg", mediaType: "image/jpeg", fileName: null }],
    })

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ messages: [{ id: "msg-2" }] })
    expect(mocks.sendMessage).toHaveBeenCalledWith(
      authMatcher,
      "conv-1",
      {
        text: "Salom",
        attachments: [
          { url: "https://cdn.example.com/uploads/ws-1/x.jpg", mediaType: "image/jpeg", fileName: null },
        ],
      },
      "http://localhost:3000"
    )
  })

  it.each([
    ["a missing chat", new Error("Conversation not found"), 404, "Chat topilmadi. U o'chirilgan bo'lishi mumkin."],
    ["a chat of another operator", new Error("Forbidden"), 403, "Bu chatga ruxsatingiz yo'q."],
    [
      "a channel limitation",
      new Error("SMS uchun media yuborish qo'llab-quvvatlanmaydi"),
      400,
      "SMS uchun media yuborish qo'llab-quvvatlanmaydi",
    ],
    ["a database error, without its query text", prismaError(), 500, "Server xatosi"],
  ])("answers for %s", async (_label, error, status, message) => {
    mocks.sendMessage.mockRejectedValue(error)

    const res = await send({ text: "Salom" })

    expect(res.status).toBe(status)
    expect((await res.json()).error).toBe(message)
  })
})
