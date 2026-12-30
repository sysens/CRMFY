import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  channelAccountFindFirst: vi.fn(),
  channelAccountFindMany: vi.fn(),
  dealFindFirst: vi.fn(),
  contactFindFirst: vi.fn(),
  contactCreate: vi.fn(async () => ({ id: "contact-new" })),
  contactIdentityUpsert: vi.fn(async () => ({})),
  ensureLeadSource: vi.fn(async () => ({ id: "source-sip" })),
  conversationUpsert: vi.fn(),
  conversationUpdate: vi.fn(),
  conversationFindUnique: vi.fn(async (): Promise<unknown> => null),
  messageCreateMany: vi.fn(),
  messageFindUniqueOrThrow: vi.fn(),
  messageUpdate: vi.fn(),
  decryptSecret: vi.fn(),
  getWorkspaceSettings: vi.fn(),
  emitEvent: vi.fn(),
  recordTimelineEvent: vi.fn(),
  broadcastRealtime: vi.fn(async () => {}),
  broadcastConversationUpdated: vi.fn(async () => {}),
  enqueueSipRecording: vi.fn(async () => {}),
  scheduleSipMissedCall: vi.fn(async () => {}),
  fetch: vi.fn(),
}))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    channelAccount: { findFirst: mocks.channelAccountFindFirst, findMany: mocks.channelAccountFindMany },
    deal: { findFirst: mocks.dealFindFirst },
    contact: { findFirst: mocks.contactFindFirst, create: mocks.contactCreate },
    contactIdentity: { upsert: mocks.contactIdentityUpsert },
    conversation: { findUnique: mocks.conversationFindUnique, upsert: mocks.conversationUpsert, update: mocks.conversationUpdate },
    message: {
      createMany: mocks.messageCreateMany,
      findUniqueOrThrow: mocks.messageFindUniqueOrThrow,
      update: mocks.messageUpdate,
    },
  },
}))

vi.mock("@/lib/server/crypto", () => ({ decryptSecret: mocks.decryptSecret }))
vi.mock("@/lib/server/events", () => ({
  emitEvent: mocks.emitEvent,
  recordTimelineEvent: mocks.recordTimelineEvent,
}))
vi.mock("@/lib/server/lead-sources", () => ({ ensureLeadSource: mocks.ensureLeadSource }))
vi.mock("@/lib/server/workspace-settings", () => ({ getWorkspaceSettings: mocks.getWorkspaceSettings }))
vi.mock("@/lib/server/realtime", () => ({
  broadcastRealtime: mocks.broadcastRealtime,
  broadcastConversationUpdated: mocks.broadcastConversationUpdated,
}))
vi.mock("@/lib/server/telephony/sip-recording", () => ({
  enqueueSipRecording: mocks.enqueueSipRecording,
  scheduleSipMissedCall: mocks.scheduleSipMissedCall,
}))
vi.mock("node:dns/promises", () => ({
  lookup: vi.fn(async () => [{ address: "93.184.216.34", family: 4 }]),
}))

import {
  detectSipTrunkCountry,
  originateSipCall,
  processSipWebhookEvent,
  toSipDialNumber,
  verifySipWebhookSecret,
} from "@/lib/server/telephony/sip.service"

const ariSecrets = JSON.stringify({
  ariUsername: "ari-user",
  ariPassword: "ari-password",
  webhookSecret: "webhook-secret-value-123",
})

function sipAccount(overrides: Partial<{ id: string; countryCode: string; phoneNumber: string; ariBaseUrl: string }> = {}) {
  return {
    id: overrides.id ?? "sip-uz",
    workspaceId: "ws-1",
    name: "SIP",
    externalId: overrides.phoneNumber ?? "+998901234567",
    accessTokenEncrypted: "encrypted",
    status: "active",
    credentials: {
      pbxType: "asterisk_ari",
      countryCode: overrides.countryCode ?? "UZ",
      phoneNumber: overrides.phoneNumber ?? "+998901234567",
      ariBaseUrl: overrides.ariBaseUrl ?? "https://pbx.example.com",
      ariApplication: "crmfy",
      endpointTemplate: "PJSIP/{phone}@trunk",
      callerId: null,
    },
  }
}

describe("SIP phone normalization", () => {
  it("does not treat a 9-digit Uzbek number starting with 90 as Turkey", () => {
    expect(detectSipTrunkCountry("90 123 45 67")).toBe("UZ")
    expect(detectSipTrunkCountry("901234567", "UZ")).toBe("UZ")
    expect(detectSipTrunkCountry("+998901234567")).toBe("UZ")
    expect(detectSipTrunkCountry("+90 530 123 45 67")).toBe("TR")
    expect(detectSipTrunkCountry("905301234567", "UZ")).toBe("TR")
    expect(detectSipTrunkCountry("901234567", "TR")).toBeNull()
  })

  it("builds an E.164 dial number using the workspace country", () => {
    expect(toSipDialNumber("90 123 45 67", null)).toBe("+998901234567")
    expect(toSipDialNumber("90 123 45 67", "UZ")).toBe("+998901234567")
    expect(toSipDialNumber("+901234567", null)).toBe("+998901234567")
    expect(toSipDialNumber("+90 530 123 45 67", "UZ")).toBe("+905301234567")
    expect(toSipDialNumber("0530 123 45 67", "TR")).toBe("+905301234567")
    expect(toSipDialNumber("abc", "UZ")).toBeNull()
  })
})

describe("SIP originate + webhook security", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal("fetch", mocks.fetch)
    mocks.decryptSecret.mockReturnValue(ariSecrets)
    mocks.getWorkspaceSettings.mockResolvedValue({ country: "UZ" })
    mocks.messageCreateMany.mockResolvedValue({ count: 1 })
    mocks.messageFindUniqueOrThrow.mockResolvedValue({ id: "msg-1", callType: "incoming", createdAt: new Date() })
  })

  it("routes a local 9-digit number to the UZ trunk and dials +998", async () => {
    mocks.channelAccountFindMany.mockResolvedValue([
      sipAccount({ id: "sip-tr", countryCode: "TR", phoneNumber: "+905301234567" }),
      sipAccount({ id: "sip-uz" }),
    ])
    mocks.fetch.mockResolvedValue(new Response(JSON.stringify({ id: "ch-1" }), { status: 200 }))

    const result = await originateSipCall({ workspaceId: "ws-1", phone: "90 123 45 67" })

    expect(result).toMatchObject({ success: true, accountId: "sip-uz" })
    expect(decodeURIComponent(String(mocks.fetch.mock.calls[0]?.[0]))).toContain("endpoint=PJSIP/998901234567@trunk")
  })

  it("blocks PBX URLs pointing to private networks and never echoes upstream bodies", async () => {
    mocks.channelAccountFindMany.mockResolvedValue([sipAccount({ ariBaseUrl: "http://10.0.0.5:8088" })])
    const blocked = await originateSipCall({ workspaceId: "ws-1", phone: "+998901112233" })
    expect(blocked).toMatchObject({ success: false, reason: "pbx_request_failed" })
    expect(mocks.fetch).not.toHaveBeenCalled()

    mocks.channelAccountFindMany.mockResolvedValue([sipAccount()])
    mocks.fetch.mockResolvedValue(new Response("internal secret page", { status: 500 }))
    const failed = await originateSipCall({ workspaceId: "ws-1", phone: "+998901112233" })
    expect(failed).toMatchObject({ success: false, detail: "PBX HTTP 500" })
    expect(JSON.stringify(failed)).not.toContain("internal secret page")
  })

  it("verifies the webhook secret and ignores disconnected accounts", async () => {
    mocks.channelAccountFindFirst.mockResolvedValue(sipAccount())

    await expect(
      verifySipWebhookSecret({ accountId: "sip-uz", providedSecret: "webhook-secret-value-123" }),
    ).resolves.toMatchObject({ valid: true })
    await expect(
      verifySipWebhookSecret({ accountId: "sip-uz", providedSecret: "webhook-secret-value-12" }),
    ).resolves.toEqual({ valid: false })
    await expect(verifySipWebhookSecret({ accountId: "sip-uz", providedSecret: null })).resolves.toEqual({
      valid: false,
    })

    const where = mocks.channelAccountFindFirst.mock.calls[0]?.[0]?.where
    expect(where).toMatchObject({ id: "sip-uz", status: { not: "disconnected" } })
  })

  it("does not link a dealId from another workspace", async () => {
    mocks.dealFindFirst.mockResolvedValue(null)
    mocks.contactFindFirst.mockResolvedValue(null)
    mocks.conversationUpsert.mockResolvedValue({ id: "conv-1", dealId: null })

    await processSipWebhookEvent({
      account: sipAccount() as Parameters<typeof processSipWebhookEvent>[0]["account"],
      payload: {
        accountId: "sip-uz",
        eventId: "evt-1",
        type: "call.inbound",
        externalCallId: "call-1",
        phoneNumber: "+998901112233",
        dealId: "deal-of-other-workspace",
      },
    })

    expect(mocks.dealFindFirst).toHaveBeenCalledWith({
      where: { id: "deal-of-other-workspace", workspaceId: "ws-1", deletedAt: null },
      select: { id: true },
    })
    const upsertArgs = mocks.conversationUpsert.mock.calls[0]?.[0]
    expect(upsertArgs.update).not.toHaveProperty("dealId")
    expect(upsertArgs.create.dealId).toBeUndefined()
  })

  it("links a dealId that belongs to the same workspace", async () => {
    mocks.dealFindFirst.mockResolvedValue({ id: "deal-1" })
    mocks.contactFindFirst.mockResolvedValue(null)
    mocks.conversationUpsert.mockResolvedValue({ id: "conv-1", dealId: "deal-1" })

    await processSipWebhookEvent({
      account: sipAccount() as Parameters<typeof processSipWebhookEvent>[0]["account"],
      payload: {
        accountId: "sip-uz",
        eventId: "evt-2",
        type: "call.inbound",
        externalCallId: "call-2",
        phoneNumber: "+998901112233",
        dealId: "deal-1",
      },
    })

    const upsertArgs = mocks.conversationUpsert.mock.calls[0]?.[0]
    expect(upsertArgs.update.dealId).toBe("deal-1")
    expect(upsertArgs.create.dealId).toBe("deal-1")
  })
})

describe("SIP call lifecycle (several events, one call)", () => {
  type Row = {
    id: string
    text: string
    callType?: string
    callDurationSeconds?: number | null
    mediaUrl?: string | null
    createdAt?: Date
    externalMessageId?: string
  }
  type SipEvent = Parameters<typeof processSipWebhookEvent>[0]["payload"]
  let row: Row | null
  let eventCount = 0

  beforeEach(() => {
    vi.clearAllMocks()
    row = null
    eventCount = 0
    mocks.contactFindFirst.mockResolvedValue(null)
    mocks.getWorkspaceSettings.mockResolvedValue({ country: "UZ" })
    mocks.conversationUpsert.mockResolvedValue({ id: "conv-1", dealId: null })
    mocks.messageCreateMany.mockImplementation(async ({ data }: { data: Row[] }) => {
      if (row?.externalMessageId === data[0]!.externalMessageId) return { count: 0 }
      row = { ...data[0]!, id: "msg-1", mediaUrl: null, createdAt: new Date() }
      return { count: 1 }
    })
    mocks.messageFindUniqueOrThrow.mockImplementation(async () => ({ ...row }))
    mocks.messageUpdate.mockImplementation(async ({ data }: { data: Partial<Row> }) => {
      row = { ...row!, ...data }
      return row
    })
  })

  const send = (type: SipEvent["type"], extra: Partial<SipEvent> = {}, credentials: Record<string, unknown> = {}) =>
    processSipWebhookEvent({
      account: {
        ...sipAccount(),
        credentials: { ...sipAccount().credentials, ...credentials },
      } as Parameters<typeof processSipWebhookEvent>[0]["account"],
      payload: {
        accountId: "sip-uz",
        // Ba'zi PBX'lar har bir eventga yangi eventId beradi: xabar qo'ng'iroq ID'si bo'yicha bitta qoladi.
        eventId: `evt-${++eventCount}`,
        externalCallId: "call-1",
        phoneNumber: "+998901112233",
        type,
        ...extra,
      },
    })
  const emitted = () => mocks.emitEvent.mock.calls.map(([event]) => event.name)

  it("turns a ringing call into a missed one and reports each state once", async () => {
    await send("call.inbound")
    await send("call.inbound")
    await send("call.missed")
    await send("call.missed")
    await send("call.completed")

    expect(row).toMatchObject({
      text: "O'tkazib yuborilgan qo'ng'iroq",
      callType: "missed",
      callDurationSeconds: null,
    })
    // Ochiq inbox: yangi qo'ng'iroq va uning o'tkazib yuborilgani bir martadan ko'rinadi.
    expect(mocks.broadcastRealtime).toHaveBeenCalledTimes(1)
    expect(mocks.broadcastRealtime).toHaveBeenCalledWith("ws-1", {
      type: "message.received",
      payload: expect.objectContaining({
        conversationId: "conv-1",
        message: expect.objectContaining({ text: "Kiruvchi qo'ng'iroq", callType: "incoming" }),
      }),
    })
    expect(mocks.broadcastConversationUpdated).toHaveBeenCalledTimes(1)
    expect(emitted()).toEqual(["call.inbound", "call.missed"])
    expect(mocks.conversationUpdate).toHaveBeenCalledTimes(1)
    expect(mocks.conversationUpdate).toHaveBeenCalledWith({
      where: { id: "conv-1" },
      data: { unreadCount: { increment: 1 } },
    })
  })

  it("keeps an answered call answered when another ringing extension reports missed", async () => {
    await send("call.inbound")
    await send("call.answered", { direction: "in" })
    await send("call.missed")
    await send("call.completed", { direction: "in", durationSeconds: 42 })
    await send("call.completed", { direction: "in" })

    expect(row).toMatchObject({ text: "Kiruvchi qo'ng'iroq", callType: "incoming", callDurationSeconds: 42 })
    expect(emitted()).toEqual(["call.inbound"])
  })

  it("keeps an outgoing call outgoing after it ends", async () => {
    await send("call.outbound", { direction: "out" })
    await send("call.completed", { direction: "out", durationSeconds: 7 })

    expect(row).toMatchObject({ callType: "outgoing", direction: "out", callDurationSeconds: 7 })
    expect(mocks.conversationUpdate).not.toHaveBeenCalled()
  })

  it("keeps an outgoing call outgoing when the PBX does not repeat the direction", async () => {
    await send("call.outbound")
    await send("call.answered")
    await send("call.completed", { durationSeconds: 7 })

    expect(row).toMatchObject({
      text: "Chiquvchi qo'ng'iroq",
      callType: "outgoing",
      direction: "out",
      callDurationSeconds: 7,
    })
  })

  it("does not treat an unanswered outgoing call as missed", async () => {
    await send("call.missed", { direction: "out" })

    expect(row).toMatchObject({ text: "Chiquvchi qo'ng'iroq", callType: "outgoing", direction: "out" })
    expect(emitted()).toEqual(["call.outbound"])
    expect(mocks.conversationUpdate).not.toHaveBeenCalled()
  })

  it("queues the recording that arrives with the final event until it is stored", async () => {
    const recordingUrl = "https://sipuni.com/records/abc.mp3"
    await send("call.inbound")
    await send("call.answered")
    expect(mocks.enqueueSipRecording).not.toHaveBeenCalled()

    await send("call.completed", { durationSeconds: 42, recordingUrl })
    expect(mocks.enqueueSipRecording).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      conversationId: "conv-1",
      messageId: "msg-1",
      recordingUrl,
    })

    row!.mediaUrl = "https://files.test/abc.mp3"
    await send("call.completed", { durationSeconds: 42, recordingUrl })
    expect(mocks.enqueueSipRecording).toHaveBeenCalledTimes(1)
  })

  it("finds the contact whose phone was saved without a plus", async () => {
    await send("call.inbound")

    const { OR } = mocks.contactFindFirst.mock.calls[0]![0].where
    expect(OR[0].phone.in).toEqual(expect.arrayContaining(["+998901112233", "998901112233"]))
    expect(OR[1].identities.some).toMatchObject({
      provider: "sip",
      OR: [{ externalId: { in: OR[0].phone.in } }, { phone: { in: OR[0].phone.in } }],
    })
  })

  it("creates a contact for a caller nobody knows and links the chat to it", async () => {
    await send("call.inbound", { phoneNumber: "901112233" })

    expect(mocks.contactCreate.mock.calls[0]).toMatchObject([
      { data: { workspaceId: "ws-1", phone: "+998901112233", leadSourceId: "source-sip", ownerId: null } },
    ])
    expect(mocks.conversationUpsert.mock.calls[0]?.[0].create.contactId).toBe("contact-new")
  })

  it.each([
    ["901112233", "UZ", "+998901112233"],
    ["998901112233", "UZ", "+998901112233"],
    ["05321234567", "TR", "+905321234567"],
    ["101", "UZ", "+101"],
  ])("keeps %s (%s) in the chat of %s", async (phoneNumber, countryCode, chatId) => {
    await send("call.inbound", { phoneNumber }, { countryCode })

    expect(mocks.conversationUpsert.mock.calls[0]?.[0].create.externalChatId).toBe(chatId)
    expect(mocks.contactCreate).toHaveBeenCalledTimes(phoneNumber === "101" ? 0 : 1)
  })

  it.each([
    [null, "contact-a"],
    [new Date(), "contact-new"],
  ])("keeps the contact the operator linked to the chat (deleted: %s)", async (deletedAt, contactId) => {
    mocks.conversationFindUnique.mockResolvedValueOnce({ contact: { id: "contact-a", deletedAt } })

    await send("call.inbound", { phoneNumber: "901112233" })

    expect(mocks.conversationUpsert.mock.calls[0]?.[0].update.contactId).toBe(contactId)
  })

  it("uses the company's country when the trunk has none", async () => {
    mocks.getWorkspaceSettings.mockResolvedValue({ country: "TR" })
    await send("call.inbound", { phoneNumber: "5321234567" }, { countryCode: null, phoneNumber: null })

    expect(mocks.conversationUpsert.mock.calls[0]?.[0].create.externalChatId).toBe("+905321234567")
  })

  describe("Sipuni queue", () => {
    const sipuni = { pbxType: "sipuni" }

    it("waits for the next operator before a call counts as missed", async () => {
      await send("call.inbound", {}, sipuni)
      await send("call.missed", {}, sipuni)
      await send("call.inbound", {}, sipuni)
      await send("call.missed", {}, sipuni)

      expect(emitted()).toEqual(["call.inbound"])
      const scheduled = mocks.scheduleSipMissedCall.mock.calls as unknown as Array<[Record<string, unknown>, number]>
      expect(scheduled).toHaveLength(3)
      expect(scheduled[0]![0]).toMatchObject({
        workspaceId: "ws-1",
        messageId: "msg-1",
        event: { name: "call.missed", entityId: "conv-1", payload: { phoneNumber: "+998901112233" } },
        timeline: { type: "call.missed", entityId: "conv-1" },
      })
      // Yangi operator jiringlayotganda uzoqroq kutiladi.
      expect(scheduled[1]![1]).toBeGreaterThan(scheduled[0]![1])

      await send("call.answered", { direction: "in" }, sipuni)
      expect(row).toMatchObject({ callType: "incoming" })
      expect(mocks.scheduleSipMissedCall).toHaveBeenCalledTimes(3)
    })

    it("reports the missed call at once when it cannot be queued", async () => {
      mocks.scheduleSipMissedCall.mockRejectedValueOnce(new Error("redis down"))
      await send("call.missed", {}, sipuni)

      expect(emitted()).toEqual(["call.missed"])
    })
  })
})
