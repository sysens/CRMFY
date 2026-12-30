import { NextRequest } from "next/server"
import { beforeEach, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ processUtelWebhook: vi.fn(), enqueue: vi.fn(async () => {}) }))

vi.mock("@/lib/server/utel/webhook-retry", () => ({ enqueueUtelWebhookRetry: mocks.enqueue }))

vi.mock("@/lib/server/utel/webhook-handler", () => ({
  processUtelWebhook: mocks.processUtelWebhook,
  resolveUtelAccountBySecret: vi.fn(async () => [
    { id: "ua-1", workspaceId: "ws-1", domain: "cc999.utel.uz", defaultExtension: "100", channelAccount: { status: "connected" } },
  ]),
}))
vi.mock("@/lib/server/monitoring", () => ({ captureError: vi.fn(async () => {}) }))
vi.mock("@/lib/server/webhook-security", () => ({
  protectWebhookRequest: vi.fn(async () => null),
  readWebhookBodyWithLimit: vi.fn(async (req: Request) => ({ ok: true, text: await req.text() })),
}))

import { POST } from "@/app/api/public/utel/webhook/[secret]/route"

const send = () =>
  POST(
    new NextRequest("https://crm.test/api/public/utel/webhook/secret-123", {
      method: "POST",
      body: JSON.stringify({ time: "12:00:00", data: { name: "call_saved", domain: "cc999.utel.uz" } }),
    }),
    { params: Promise.resolve({ secret: "secret-123" }) },
  )

beforeEach(() => vi.clearAllMocks())

it("queues an event that could not be saved, because Utel does not promise to send it again", async () => {
  mocks.processUtelWebhook.mockRejectedValueOnce(new Error("db down"))
  const response = await send()
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ ok: true, queued: true })
  expect(mocks.enqueue).toHaveBeenCalledWith({
    accountId: "ua-1",
    payload: { time: "12:00:00", data: { name: "call_saved", domain: "cc999.utel.uz" } },
  })
})

it("does not confirm an event that could be neither saved nor queued", async () => {
  mocks.processUtelWebhook.mockRejectedValueOnce(new Error("db down"))
  mocks.enqueue.mockRejectedValueOnce(new Error("redis down"))
  expect((await send()).status).toBe(500)

  mocks.processUtelWebhook.mockResolvedValueOnce({ callId: "call-1", conversationId: "conv-1" })
  const response = await send()
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({ ok: true, callId: "call-1" })
})
