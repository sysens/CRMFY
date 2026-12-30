import { createHmac } from "node:crypto"

import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { prismaMock, tx } = vi.hoisted(() => {
  const tx = {
    conversation: { upsert: vi.fn(async () => ({ id: "conv-1" })) },
    message: { create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "msg-1", ...data })) },
  }
  return {
    tx,
    prismaMock: {
      webhookIdempotency: { create: vi.fn(async () => ({ id: "idem-1" })), delete: vi.fn() },
      webhookLog: { create: vi.fn(async () => ({ id: "log-1" })) },
      contactIdentity: { findUnique: vi.fn(async () => ({ contactId: "contact-1" })) },
      $transaction: vi.fn(async (run: (client: typeof tx) => Promise<unknown>) => run(tx)),
    },
  }
})

vi.mock("@/lib/server/db", () => ({ prisma: prismaMock }))
vi.mock("@/lib/server/logger", () => ({
  logger: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}))
vi.mock("@/lib/server/lead-sources", () => ({ ensureLeadSource: vi.fn() }))
vi.mock("@/lib/server/services/contact/contact.repository", () => ({
  restoreContactOnInbound: vi.fn(async () => "contact-1"),
}))
vi.mock("@/lib/server/services/inbox-lead-bridge", () => ({ ensureLeadForConversation: vi.fn() }))
vi.mock("@/lib/server/events", () => ({ emitEvent: vi.fn(), recordTimelineEvent: vi.fn() }))
vi.mock("@/lib/server/monitoring", () => ({ captureError: vi.fn() }))
vi.mock("@/lib/server/realtime", () => ({ broadcastRealtime: vi.fn() }))
vi.mock("@/lib/server/crypto", () => ({ decryptSecret: (value: string) => value }))
vi.mock("@/lib/server/media-storage", () => ({ uploadRemoteMediaToR2: vi.fn(async () => null) }))
vi.mock("@/lib/server/channel-account-resolution", () => ({
  resolveConnectedAccountResolution: vi.fn(async () => ({
    account: { id: "ca-1", workspaceId: "ws-1", userId: "user-1", accessTokenEncrypted: null },
    duplicateInWorkspace: false,
    matchCount: 1,
    workspaceCount: 1,
  })),
}))
vi.mock("@/lib/server/webhook-security", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/webhook-security")>()),
  protectWebhookRequest: vi.fn(async () => null),
}))

import { POST } from "../route"
import { logger } from "@/lib/server/logger"

function signedRequest(payload: unknown, secret: string) {
  const body = JSON.stringify(payload)
  return new NextRequest("http://localhost/api/public/instagram/webhook", {
    method: "POST",
    body,
    headers: { "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(body).digest("hex")}` },
  })
}

const message = (mid: string, text: string | null) => ({
  sender: { id: "customer-1" },
  recipient: { id: "ig-1" },
  timestamp: 1_767_000_000_000,
  message: { mid, text },
})

describe("direct Instagram webhook", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv("FACEBOOK_APP_SECRET", "facebook-secret")
    vi.stubEnv("INSTAGRAM_APP_SECRET", "instagram-secret")
  })

  afterEach(() => vi.unstubAllEnvs())

  it("keeps the readable messages of a delivery and logs the others", async () => {
    const response = await POST(
      signedRequest(
        { object: "instagram", entry: [{ id: 5 }, { id: "ig-1", messaging: [message("m-1", null), message("m-2", "salom")] }] },
        "facebook-secret"
      )
    )

    expect(response.status).toBe(200)
    expect(tx.message.create).toHaveBeenCalledTimes(1)
    expect(tx.message.create.mock.calls[0]?.[0].data).toMatchObject({
      workspaceId: "ws-1",
      externalMessageId: "m-2",
      text: "salom",
    })
    expect(logger.warn).toHaveBeenCalledWith("[instagram webhook] entry in an unknown format skipped")
    expect(logger.warn).toHaveBeenCalledWith(
      { workspaceId: "ws-1" },
      "[instagram webhook] message in an unknown format skipped"
    )
  })

  it("accepts the signature of either configured app and no other", async () => {
    const status = async (secret: string) => (await POST(signedRequest({ object: "page" }, secret))).status

    expect(await status("facebook-secret")).toBe(200)
    expect(await status("instagram-secret")).toBe(200)
    expect(await status("other-secret")).toBe(401)

    vi.stubEnv("FACEBOOK_APP_SECRET", "")
    expect(await status("facebook-secret")).toBe(401)
    vi.stubEnv("INSTAGRAM_APP_SECRET", "")
    expect(await status("")).toBe(503)
  })
})
