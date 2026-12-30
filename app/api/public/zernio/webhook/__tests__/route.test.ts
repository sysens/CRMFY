import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  create: vi.fn(),
  resolveAccounts: vi.fn(),
  sync: vi.fn(async () => undefined),
  refresh: vi.fn(async () => undefined),
}))

vi.mock("@/lib/server/db", () => ({
  prisma: { webhookLog: { findFirst: mocks.findFirst, create: mocks.create } },
}))
vi.mock("@/lib/server/load-test-auth", () => ({
  isAllowedLoadTestWorkspace: vi.fn(() => false),
  isAuthorizedLoadTestRequest: vi.fn(() => false),
}))
vi.mock("@/lib/server/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))
vi.mock("@/lib/server/webhook-security", () => ({
  protectWebhookRequest: vi.fn(async () => null),
  readWebhookBodyWithLimit: vi.fn(async (request: NextRequest) => ({ ok: true, text: await request.text() })),
}))
vi.mock("@/lib/server/zernio-webhook", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/zernio-webhook")>()),
  resolveZernioMessageWebhookChannelAccounts: mocks.resolveAccounts,
  verifyZernioWebhookSignature: vi.fn(() => true),
}))
vi.mock("@/lib/server/zernio-inbox-sync", () => ({
  refreshZernioConversationMessages: mocks.refresh,
  syncConnectedZernioInboxes: mocks.sync,
}))

async function deliver(payload: object = { event: "message.received" }) {
  const { POST } = await import("@/app/api/public/zernio/webhook/route")
  const response = await POST(
    new NextRequest("http://localhost:3000/api/public/zernio/webhook", {
      method: "POST",
      body: JSON.stringify({ id: "evt-1", ...payload }),
    })
  )
  return response.json()
}

describe("POST /api/public/zernio/webhook", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv("ZERNIO_WEBHOOK_SECRET", "test-secret")
    mocks.resolveAccounts.mockResolvedValue([
      { id: "account-1", workspaceId: "ws-1", provider: "instagram" },
      { id: "account-2", workspaceId: "ws-1", provider: "instagram" },
    ])
    mocks.findFirst.mockResolvedValue(null)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it("logs and syncs a new event once per channel account", async () => {
    expect(await deliver()).toEqual({ ok: true })

    expect(mocks.create).toHaveBeenCalledTimes(2)
    expect(mocks.sync).toHaveBeenCalledTimes(2)
    expect(mocks.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          workspaceId: "ws-1",
          provider: "instagram",
          externalEventId: "evt-1",
          metadata: { path: ["channelAccountId"], equals: "account-1" },
        },
      })
    )
  })

  it.each(["message.read", "message.edited", "message.deleted"])("refreshes the chat of a %s event", async (event) => {
    mocks.resolveAccounts.mockResolvedValue([{ id: "account-1", workspaceId: "ws-1", provider: "instagram" }])

    expect(await deliver({ event, conversation: { id: "internal-1", platformConversationId: "zc-1" } })).toEqual({ ok: true })

    expect(mocks.refresh).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      channelAccountId: "account-1",
      externalChatIds: ["zc-1", "internal-1"],
    })
    expect(mocks.sync).not.toHaveBeenCalled()
  })

  it("ignores a retried event", async () => {
    mocks.findFirst.mockResolvedValue({ id: "log-1" })

    expect(await deliver()).toEqual({ ok: true, deduped: true })
    expect(mocks.create).not.toHaveBeenCalled()
    expect(mocks.sync).not.toHaveBeenCalled()
  })
})
