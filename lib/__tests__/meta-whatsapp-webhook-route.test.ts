import { createHmac } from "node:crypto"

import { PrismaClientKnownRequestError } from "@prisma/client/runtime/library"
import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    webhookIdempotency: {
      create: vi.fn(),
      delete: vi.fn(),
    },
    webhookLog: {
      create: vi.fn(),
    },
    contactIdentity: {
      findUnique: vi.fn(),
    },
    message: {
      findMany: vi.fn(),
      updateMany: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}))

vi.mock("@/lib/server/db", () => ({ prisma: prismaMock }))
vi.mock("@/lib/server/logger", () => ({
  logger: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}))
vi.mock("@/lib/server/lead-sources", () => ({
  ensureLeadSource: vi.fn(async () => ({ id: "ls-1" })),
}))
vi.mock("@/lib/server/events", () => ({
  emitEvent: vi.fn(async () => {}),
  recordTimelineEvent: vi.fn(async () => {}),
}))
vi.mock("@/lib/server/monitoring", () => ({ captureError: vi.fn() }))
vi.mock("@/lib/server/realtime", () => ({ broadcastRealtime: vi.fn(async () => {}) }))
vi.mock("@/lib/server/crypto", () => ({ decryptSecret: (value: string) => value }))
vi.mock("@/lib/server/cache/workspace-cache", () => ({
  invalidateConversationsCache: vi.fn(async () => {}),
}))
vi.mock("@/lib/server/media-storage", () => ({ uploadRemoteMediaToR2: vi.fn(async () => null) }))
vi.mock("@/lib/server/whatsapp-accounts", () => ({
  resolveWhatsAppCloudWebhookAccount: vi.fn(async () => ({
    id: "ca-1",
    workspaceId: "ws-1",
    accessTokenEncrypted: "ENV_CONFIGURED",
  })),
}))
vi.mock("@/lib/server/webhook-security", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/server/webhook-security")>()
  return { ...actual, protectWebhookRequest: vi.fn(async () => null) }
})

import { GET, POST } from "@/app/api/public/whatsapp/webhook/route"

const APP_SECRET = "wa-app-secret"

function signedRequest(payload: unknown): NextRequest {
  const body = JSON.stringify(payload)
  const signature = createHmac("sha256", APP_SECRET).update(body).digest("hex")
  return new NextRequest("http://localhost/api/public/whatsapp/webhook", {
    method: "POST",
    body,
    headers: {
      "content-type": "application/json",
      "x-hub-signature-256": `sha256=${signature}`,
    },
  })
}

const inboundPayload = {
  entry: [
    {
      id: "waba-1",
      changes: [
        {
          value: {
            metadata: { phone_number_id: "pn-1" },
            contacts: [{ wa_id: "998901112233", profile: { name: "Ali" } }],
            messages: [
              { id: "wamid.1", from: "998901112233", type: "text", text: { body: "salom" } },
            ],
          },
        },
      ],
    },
  ],
}

describe("WhatsApp Cloud webhook route", () => {
  beforeEach(() => {
    vi.stubEnv("WHATSAPP_APP_SECRET", APP_SECRET)
    vi.stubEnv("WHATSAPP_VERIFY_TOKEN", "verify-me")
    prismaMock.webhookIdempotency.create.mockResolvedValue({ id: "idem-1" })
    prismaMock.webhookIdempotency.delete.mockResolvedValue({})
    prismaMock.webhookLog.create.mockResolvedValue({
      id: "log-1",
      provider: "whatsapp",
      externalEventId: "wamid.1",
      status: "ok",
      deduped: false,
      message: null,
      metadata: null,
      createdAt: new Date(),
    })
    prismaMock.contactIdentity.findUnique.mockResolvedValue({ contactId: "contact-1" })
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.clearAllMocks()
  })

  it("rejects a bad signature with 401", async () => {
    const req = new NextRequest("http://localhost/api/public/whatsapp/webhook", {
      method: "POST",
      body: JSON.stringify(inboundPayload),
      headers: { "x-hub-signature-256": `sha256=${"0".repeat(64)}` },
    })

    const res = await POST(req)
    expect(res.status).toBe(401)
  })

  it("returns 500 and drops the idempotency row when persisting fails, so Meta retries", async () => {
    prismaMock.$transaction.mockRejectedValue(new Error("db down"))

    const res = await POST(signedRequest(inboundPayload))

    expect(res.status).toBe(500)
    expect(prismaMock.webhookIdempotency.delete).toHaveBeenCalledWith({ where: { id: "idem-1" } })
  })

  it("acknowledges a redelivery whose message is already persisted", async () => {
    prismaMock.$transaction.mockRejectedValue(
      new PrismaClientKnownRequestError("Unique constraint failed", {
        code: "P2002",
        clientVersion: "6.19.0",
        meta: { modelName: "Message", target: ["workspaceId", "conversationId", "externalMessageId"] },
      })
    )

    const res = await POST(signedRequest(inboundPayload))

    expect(res.status).toBe(200)
    expect(prismaMock.webhookIdempotency.delete).not.toHaveBeenCalled()
  })

  it("returns 200 when the message is persisted", async () => {
    prismaMock.$transaction.mockResolvedValue({
      conversationId: "conv-1",
      savedMessage: {
        id: "m-1",
        externalMessageId: "wamid.1",
        text: "salom",
        mediaUrl: null,
        mediaType: null,
        direction: "in",
        createdAt: new Date(),
      },
    })

    const res = await POST(signedRequest(inboundPayload))

    expect(res.status).toBe(200)
    expect(prismaMock.webhookIdempotency.delete).not.toHaveBeenCalled()
  })

  it("verifies the hub.verify_token handshake", async () => {
    const ok = await GET(
      new NextRequest(
        "http://localhost/api/public/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=42"
      )
    )
    expect(ok.status).toBe(200)
    expect(await ok.text()).toBe("42")

    const bad = await GET(
      new NextRequest(
        "http://localhost/api/public/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=42"
      )
    )
    expect(bad.status).toBe(403)
  })
})
