import { NextRequest } from "next/server"
import { beforeEach, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  processSipWebhookEvent: vi.fn(async () => ({ conversationId: "conv-1", messageId: "msg-1" })),
  verifySipWebhookSecret: vi.fn(async ({ providedSecret }: { providedSecret: string | null }) =>
    providedSecret === "right" ? { valid: true, account: { id: "acc-1" } } : { valid: false },
  ),
}))

vi.mock("@/lib/server/telephony/sip.service", async () => ({
  ...mocks,
  normalizeSipuniWebhookEvent: (await vi.importActual<typeof import("@/lib/server/telephony/sipuni.adapter")>(
    "@/lib/server/telephony/sipuni.adapter",
  )).normalizeSipuniWebhook,
}))
vi.mock("@/lib/server/webhook-security", () => ({
  protectWebhookRequest: vi.fn(async () => null),
  readWebhookBodyWithLimit: vi.fn(async (req: Request) => ({ ok: true, text: await req.text() })),
}))

import { GET, POST } from "@/app/api/public/telephony/sipuni/webhook/route"

const event = "event=2&status=NOANSWER&call_id=c-1&src_type=1&src_num=998901234567&dst_type=2&dst_num=101"
const url = (secret: string, query = "") =>
  `https://crm.test/api/public/telephony/sipuni/webhook?accountId=acc-1&secret=${secret}${query}`

beforeEach(() => vi.clearAllMocks())

it.each([
  ["GET", () => GET(new NextRequest(url("right", `&${event}`)))],
  ["POST", () => POST(new NextRequest(url("right"), { method: "POST", body: event }))],
])("records a Sipuni event sent by %s", async (_method, send) => {
  const response = await send()

  expect(await response.json()).toMatchObject({ success: true, messageId: "msg-1" })
  expect(mocks.processSipWebhookEvent).toHaveBeenCalledWith({
    account: { id: "acc-1" },
    payload: expect.objectContaining({ type: "call.missed", externalCallId: "c-1", phoneNumber: "998901234567" }),
  })
})

it("rejects a wrong secret", async () => {
  const response = await GET(new NextRequest(url("wrong", `&${event}`)))

  expect(response.status).toBe(401)
  expect(mocks.processSipWebhookEvent).not.toHaveBeenCalled()
})

it("acknowledges internal calls without saving them", async () => {
  const response = await GET(
    new NextRequest(url("right", "&event=1&call_id=c-2&src_type=2&src_num=101&dst_type=2&dst_num=102")),
  )

  expect(await response.json()).toEqual({ success: true, skipped: true })
  expect(mocks.processSipWebhookEvent).not.toHaveBeenCalled()
})
