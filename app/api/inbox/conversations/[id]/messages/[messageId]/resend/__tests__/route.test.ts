import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  hasResourceActionForAuth: vi.fn(),
  assertConversationAccess: vi.fn(),
  conversationFindFirst: vi.fn(),
  messageUpdateMany: vi.fn(),
  enqueueOutboundMessage: vi.fn(),
  broadcastRealtime: vi.fn(),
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
vi.mock("@/lib/server/events", () => ({ emitEvent: vi.fn() }))
vi.mock("@/lib/server/cache/workspace-cache", () => ({ invalidateConversationsCache: vi.fn() }))
vi.mock("@/lib/server/realtime", () => ({ broadcastRealtime: mocks.broadcastRealtime }))
vi.mock("@/lib/server/outbound", () => ({ enqueueOutboundMessage: mocks.enqueueOutboundMessage }))
vi.mock("@/lib/server/logger", () => ({
  logger: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}))
vi.mock("@/lib/server/db", () => ({
  prisma: {
    conversation: { findFirst: mocks.conversationFindFirst },
    message: { updateMany: mocks.messageUpdateMany },
  },
  getIsolatedPrisma: vi.fn(() => ({})),
  runWithDbRequestScope: vi.fn(async (_scope: unknown, fn: () => Promise<Response>) => fn()),
}))

import { POST } from "../route"

const resend = () =>
  POST(new NextRequest("http://localhost/api/inbox/conversations/conv-1/messages/msg-1/resend", { method: "POST" }), {
    params: Promise.resolve({ id: "conv-1", messageId: "msg-1" }),
  })

describe("resend message route", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.hasResourceActionForAuth.mockResolvedValue(true)
    mocks.assertConversationAccess.mockResolvedValue(undefined)
    mocks.conversationFindFirst.mockResolvedValue({ id: "conv-1", channelAccount: { provider: "whatsapp" } })
    mocks.messageUpdateMany.mockResolvedValue({ count: 1 })
    mocks.enqueueOutboundMessage.mockResolvedValue(undefined)
    mocks.broadcastRealtime.mockResolvedValue(undefined)
  })

  it("puts a failed message back in the queue", async () => {
    const res = await resend()

    expect(res.status).toBe(200)
    expect(mocks.messageUpdateMany).toHaveBeenCalledWith({
      where: {
        id: "msg-1",
        workspaceId: "ws-1",
        conversationId: "conv-1",
        direction: "out",
        status: "failed",
        deletedAt: null,
      },
      data: { status: "pending", failureReason: null },
    })
    expect(mocks.enqueueOutboundMessage).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      conversationId: "conv-1",
      messageId: "msg-1",
    })
  })

  it("does not queue a message that is not failed", async () => {
    mocks.messageUpdateMany.mockResolvedValue({ count: 0 })

    expect((await resend()).status).toBe(409)
    expect(mocks.enqueueOutboundMessage).not.toHaveBeenCalled()
  })

  it("rejects users without create permission or access to the chat", async () => {
    mocks.hasResourceActionForAuth.mockResolvedValueOnce(false)
    expect((await resend()).status).toBe(403)

    mocks.assertConversationAccess.mockRejectedValueOnce(new Error("Forbidden"))
    expect((await resend()).status).toBe(403)

    expect(mocks.messageUpdateMany).not.toHaveBeenCalled()
  })

  it("reports a queue outage", async () => {
    mocks.enqueueOutboundMessage.mockRejectedValue(new Error("redis down"))

    expect((await resend()).status).toBe(503)
  })
})
