import { createHmac } from "node:crypto"

import { PrismaClientKnownRequestError } from "@prisma/client/runtime/client"
import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { prismaMock, ensureLeadForConversation } = vi.hoisted(() => ({
  ensureLeadForConversation: vi.fn(),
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
vi.mock("@/lib/server/services/inbox-lead-bridge", () => ({ ensureLeadForConversation }))
vi.mock("@/lib/server/whatsapp-accounts", () => ({
  WHATSAPP_CLOUD_GRAPH_VERSION: "v26.0",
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
import { logger } from "@/lib/server/logger"
import { uploadRemoteMediaToR2 } from "@/lib/server/media-storage"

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

  describe("contact matching and chat reopening", () => {
    const tx = {
      $executeRaw: vi.fn(async () => 1),
      contactIdentity: { findUnique: vi.fn(), findFirst: vi.fn(), create: vi.fn() },
      contact: { findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn(), updateMany: vi.fn(async () => ({ count: 1 })) },
      timelineEvent: { create: vi.fn() },
      conversation: { upsert: vi.fn(async () => ({ id: "conv-1" })), updateMany: vi.fn(async () => ({ count: 1 })) },
      message: {
        create: vi.fn(async (_input: { data: { text: string } }) => ({ id: "m-1", text: "salom", createdAt: new Date() })),
      },
    }

    beforeEach(() => {
      prismaMock.contactIdentity.findUnique.mockResolvedValue(null)
      tx.contactIdentity.findUnique.mockResolvedValue(null)
      tx.contactIdentity.findFirst.mockResolvedValue(null)
      tx.contact.findFirst.mockResolvedValue(null)
      tx.contact.findUnique.mockResolvedValue({ phone: null, email: null, deletedAt: null })
      tx.contact.create.mockResolvedValue({ id: "contact-new" })
      prismaMock.$transaction.mockImplementation(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx))
    })

    it("uses the CRM contact with the same phone and brings an archived chat back", async () => {
      tx.contact.findFirst.mockImplementation(async ({ where }) =>
        where.phone.in.includes("+998901112233") ? { id: "contact-crm" } : null
      )

      const res = await POST(signedRequest(inboundPayload))

      expect(res.status).toBe(200)
      expect(tx.contact.create).not.toHaveBeenCalled()
      expect(tx.contactIdentity.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ contactId: "contact-crm", externalId: "998901112233", phone: "+998901112233" }),
      })
      expect(tx.conversation.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          update: expect.objectContaining({ contactId: "contact-crm", archivedAt: null, deletedAt: null }),
        })
      )
      expect(ensureLeadForConversation).toHaveBeenCalledWith(
        expect.objectContaining({ workspaceId: "ws-1", conversationId: "conv-1", contactId: "contact-crm", provider: "whatsapp" })
      )
    })

    it("reuses the WhatsApp Web identity without repeating its unique phone", async () => {
      tx.contactIdentity.findFirst.mockResolvedValue({ contactId: "contact-web" })

      const res = await POST(signedRequest(inboundPayload))

      expect(res.status).toBe(200)
      expect(tx.contact.create).not.toHaveBeenCalled()
      expect(tx.contactIdentity.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ contactId: "contact-web", phone: undefined }),
      })
    })

    it("restores a trashed contact and only moves the chat time forward", async () => {
      tx.contactIdentity.findUnique.mockResolvedValue({ contactId: "contact-1" })
      tx.contact.findUnique.mockResolvedValue({ phone: null, email: null, deletedAt: new Date() })
      const payload = structuredClone(inboundPayload)
      Object.assign(payload.entry[0]!.changes[0]!.value.messages[0]!, { timestamp: "1790000000" })

      const res = await POST(signedRequest(payload))

      expect(res.status).toBe(200)
      expect(tx.contact.updateMany).toHaveBeenCalledWith({
        where: { id: "contact-1", workspaceId: "ws-1", deletedAt: { not: null } },
        data: { deletedAt: null },
      })
      const messageAt = new Date(1_790_000_000_000)
      expect(tx.conversation.upsert).toHaveBeenCalledWith(
        expect.objectContaining({ update: expect.not.objectContaining({ lastMessageAt: expect.anything() }) })
      )
      expect(tx.conversation.updateMany).toHaveBeenCalledWith({
        where: { id: "conv-1", workspaceId: "ws-1", OR: [{ lastMessageAt: null }, { lastMessageAt: { lt: messageAt } }] },
        data: { lastMessageAt: messageAt },
      })
    })

    it("downloads a file again when the first attempt fails", async () => {
      vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "token")
      const fetchMock = vi
        .fn()
        .mockRejectedValueOnce(new Error("fetch failed"))
        .mockResolvedValueOnce(Response.json({ url: "https://lookaside.example/p", mime_type: "image/jpeg" }))
      vi.stubGlobal("fetch", fetchMock)
      vi.mocked(uploadRemoteMediaToR2).mockResolvedValueOnce({
        url: "https://cdn.example.uz/p.jpg",
        mediaType: "image/jpeg",
        key: "p.jpg",
      })
      const payload = structuredClone(inboundPayload)
      Object.assign(payload.entry[0]!.changes[0]!.value.messages[0]!, {
        type: "image",
        text: undefined,
        image: { id: "media-1", mime_type: "image/jpeg" },
      })

      const res = await POST(signedRequest(payload))
      vi.unstubAllGlobals()

      expect(res.status).toBe(200)
      expect(fetchMock).toHaveBeenCalledTimes(2)
      expect(tx.message.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ mediaUrl: "https://cdn.example.uz/p.jpg" }) })
      )
    })

    it("stores a message from a customer whose number is hidden behind a username", async () => {
      const userId = "UZ.13491208655302741918"
      const deliver = (messages: unknown[]) =>
        POST(
          signedRequest({
            entry: [
              {
                changes: [
                  { value: { contacts: [{ user_id: userId, profile: { username: "ali_uz" } }], messages } },
                ],
              },
            ],
          })
        )

      const res = await deliver([
        { id: "wamid.u1", from_user_id: userId, type: "text", text: { body: "Narxi qancha?" } },
        { id: "wamid.u2", from: "998901112233", type: "text", text: { body: "salom" } },
      ])

      expect(res.status).toBe(200)
      expect(tx.contact.create).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ data: expect.objectContaining({ name: "ali_uz", phone: null }) })
      )
      expect(tx.conversation.upsert).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ create: expect.objectContaining({ externalChatId: userId }) })
      )
      expect(tx.message.create.mock.calls.map(([input]) => input.data.text)).toEqual(["Narxi qancha?", "salom"])
    })

    it("keeps the other messages of a delivery when one is malformed", async () => {
      const payload = structuredClone(inboundPayload)
      const { messages } = payload.entry[0]!.changes[0]!.value
      messages.unshift({ id: 5 } as never, { id: "wamid.0", type: "text" } as never)

      const res = await POST(signedRequest(payload))

      expect(res.status).toBe(200)
      expect(tx.message.create).toHaveBeenCalledTimes(1)
      expect(logger.warn).toHaveBeenCalledTimes(2)
    })

    it("logs why the file of a customer could not be fetched", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 500 })
      vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "token")
      vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: { code: 190 } }, { status: 401 })))
      const payload = structuredClone(inboundPayload)
      Object.assign(payload.entry[0]!.changes[0]!.value.messages[0]!, { type: "image", text: undefined, image: { id: "media-1" } })

      const res = await POST(signedRequest(payload))
      vi.unstubAllGlobals()
      vi.useRealTimers()

      expect(res.status).toBe(200)
      expect(logger.warn).toHaveBeenCalledWith(
        expect.objectContaining({ mediaId: "media-1", err: expect.objectContaining({ message: expect.stringContaining("401") }) }),
        expect.any(String)
      )
      expect(tx.message.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ text: "[Image]", mediaUrl: null }) })
      )
    })

    it("stores a new contact phone as +digits", async () => {
      await POST(signedRequest(inboundPayload))

      expect(tx.contact.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ phone: "+998901112233" }) })
      )
    })

    it.each([
      [
        "a location",
        { type: "location", location: { latitude: 41.31, longitude: 69.24, name: "Ofis", address: "Chilonzor 5" } },
        "Joylashuv: https://www.google.com/maps?q=41.31,69.24\nOfis, Chilonzor 5",
      ],
      [
        "a contact card",
        {
          type: "contacts",
          contacts: [{ name: { formatted_name: "Vali Aliyev" }, phones: [{ phone: "+998 90 555 44 33", wa_id: "1" }] }],
        },
        "Kontakt: Vali Aliyev, +998 90 555 44 33",
      ],
      ["a template button", { type: "button", button: { text: "Ha, kelaman", payload: "yes" } }, "Ha, kelaman"],
      [
        "a list choice",
        { type: "interactive", interactive: { type: "list_reply", list_reply: { id: "1", title: "IELTS kursi" } } },
        "IELTS kursi",
      ],
      ["an unknown type", { type: "order", location: "broken" }, "Bu turdagi xabarni CRM ko'rsata olmaydi"],
    ])("stores readable text for %s", async (_case, message, text) => {
      const res = await POST(
        signedRequest({
          entry: [{ changes: [{ value: { messages: [{ id: "wamid.2", from: "998901112233", ...message }] } }] }],
        })
      )

      expect(res.status).toBe(200)
      expect(tx.message.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ text }) })
      )
    })

    it("does not turn a reaction into a message", async () => {
      const res = await POST(
        signedRequest({
          entry: [
            {
              changes: [
                {
                  value: {
                    messages: [
                      {
                        id: "wamid.3",
                        from: "998901112233",
                        type: "reaction",
                        reaction: { message_id: "wamid.1", emoji: "👍" },
                      },
                    ],
                  },
                },
              ],
            },
          ],
        })
      )

      expect(res.status).toBe(200)
      expect(tx.message.create).not.toHaveBeenCalled()
    })
  })

  it.each([
    ["delivered", "sent", ["pending"]],
    ["failed", "failed", ["pending", "sent"]],
    ["read", "read", ["pending", "sent", "failed"]],
  ])("applies a %s event only to messages in an earlier state", async (event, status, previous) => {
    prismaMock.message.findMany.mockResolvedValue([{ id: "m-1", conversationId: "conv-1" }])

    await POST(
      signedRequest({ entry: [{ changes: [{ value: { statuses: [{ id: "wamid.9", status: event }] } }] }] })
    )

    expect(prismaMock.message.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ status: { in: previous } }) })
    )
    expect(prismaMock.message.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["m-1"] }, status: { in: previous } },
      data: { status, failureReason: null },
    })
  })

  it("keeps the reason of a message that Meta could not deliver", async () => {
    prismaMock.message.findMany.mockResolvedValue([{ id: "m-1", conversationId: "conv-1" }])
    const statuses = [{ id: "wamid.9", status: "failed", errors: [{ code: 131047, title: "Re-engagement message" }] }]

    await POST(signedRequest({ entry: [{ changes: [{ value: { statuses } }] }] }))

    expect(prismaMock.message.updateMany.mock.calls[0][0].data).toEqual({
      status: "failed",
      failureReason: expect.stringContaining("24 soatda"),
    })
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
