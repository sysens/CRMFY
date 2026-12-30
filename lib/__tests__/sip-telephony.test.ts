import { createHash } from "crypto"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  channelAccountFindMany: vi.fn(),
  decryptSecret: vi.fn(),
  fetch: vi.fn(),
}))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    channelAccount: {
      findMany: mocks.channelAccountFindMany,
    },
  },
}))

vi.mock("@/lib/server/crypto", () => ({
  decryptSecret: mocks.decryptSecret,
}))

// SSRF guard resolves the PBX host before each ARI request — keep tests offline/deterministic.
vi.mock("node:dns/promises", () => ({
  lookup: vi.fn(async () => [{ address: "93.184.216.34", family: 4 }]),
}))

describe("SIP telephony", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal("fetch", mocks.fetch)
    mocks.decryptSecret.mockReturnValue(JSON.stringify({
      ariUsername: "ari-user",
      ariPassword: "ari-password",
      webhookSecret: "webhook-secret-value",
    }))
  })

  it("routes Turkish numbers through the Turkish SIP trunk", async () => {
    const { originateSipCall } = await import("@/lib/server/telephony/sip.service")

    mocks.channelAccountFindMany.mockResolvedValue([
      {
        id: "sip-uz",
        workspaceId: "ws-1",
        name: "Uztelecom",
        externalId: "+998901234567",
        accessTokenEncrypted: "encrypted-uz",
        status: "active",
        credentials: {
          pbxType: "asterisk_ari",
          countryCode: "UZ",
          phoneNumber: "+998901234567",
          ariBaseUrl: "https://pbx.uz",
          ariApplication: "crmfy",
          endpointTemplate: "PJSIP/{phone}@uztelecom-trunk",
          callerId: null,
        },
      },
      {
        id: "sip-tr",
        workspaceId: "ws-1",
        name: "Turk Telekom",
        externalId: "+905301234567",
        accessTokenEncrypted: "encrypted-tr",
        status: "active",
        credentials: {
          pbxType: "asterisk_ari",
          countryCode: "TR",
          phoneNumber: "+905301234567",
          ariBaseUrl: "https://pbx.tr",
          ariApplication: "crmfy",
          endpointTemplate: "PJSIP/{phone}@turktelekom-trunk",
          callerId: null,
        },
      },
    ])
    mocks.fetch.mockResolvedValue(new Response(JSON.stringify({ id: "call-tr" }), { status: 200 }))

    const result = await originateSipCall({
      workspaceId: "ws-1",
      phone: "+90 530 123 45 67",
      dealId: "deal-1",
    })

    expect(result).toEqual({
      success: true,
      accountId: "sip-tr",
      externalCallId: "call-tr",
      provider: "asterisk_ari",
    })

    const requestUrl = String(mocks.fetch.mock.calls[0]?.[0])
    expect(requestUrl).toContain("https://pbx.tr/ari/channels")
    expect(decodeURIComponent(requestUrl)).toContain("endpoint=PJSIP/905301234567@turktelekom-trunk")
    // ARI kanal o'zgaruvchilarini URL'dan emas, JSON tanadan oladi.
    expect(requestUrl).not.toContain("variables")
    const init = mocks.fetch.mock.calls[0]?.[1]
    expect(init.headers).toMatchObject({ "Content-Type": "application/json" })
    expect(JSON.parse(init.body).variables).toMatchObject({ CRMFY_WORKSPACE_ID: "ws-1", CRMFY_DEAL_ID: "deal-1" })
  }, 30_000) // first test pays the cold dynamic-import cost of sip.service

  it("originates a Sipuni call with MD5 signature", async () => {
    const { originateSipCall } = await import("@/lib/server/telephony/sip.service")

    mocks.decryptSecret.mockReturnValueOnce(
      JSON.stringify({
        sipuniSecret: "sipuni-secret-key",
        webhookSecret: "webhook-secret-value",
      })
    )

    mocks.channelAccountFindMany.mockResolvedValue([
      {
        id: "sip-sipuni-uz",
        workspaceId: "ws-1",
        name: "Fonix UZ",
        externalId: "+998901112233",
        accessTokenEncrypted: "encrypted-sipuni",
        status: "active",
        credentials: {
          pbxType: "sipuni",
          countryCode: "UZ",
          phoneNumber: "+998901112233",
          sipuniUser: "user-42",
          sipnumber: "101",
          sipnumber2: null,
          callerId: null,
        },
      },
    ])
    mocks.fetch.mockResolvedValue(new Response(JSON.stringify({ id: "sipuni-call-xyz" }), { status: 200 }))

    const result = await originateSipCall({
      workspaceId: "ws-1",
      phone: "+998 99 765 43 21",
    })

    expect(result).toEqual({
      success: true,
      accountId: "sip-sipuni-uz",
      externalCallId: "sipuni-call-xyz",
      provider: "sipuni",
    })

    const [requestedUrl, requestInit] = mocks.fetch.mock.calls[0] ?? []
    expect(String(requestedUrl)).toBe("https://sipuni.com/api/callback/call_external")
    expect(requestInit).toBeDefined()
    const body = new URLSearchParams(String((requestInit as RequestInit | undefined)?.body ?? ""))
    expect(body.get("phoneFrom")).toBe("998901112233")
    expect(body.get("phoneTo")).toBe("998997654321")
    expect(body.get("sipnumber")).toBe("101")
    expect(body.get("sipnumber2")).toBe("")
    expect(body.get("user")).toBe("user-42")
    const expectedHash = createHash("md5")
      .update("998901112233+998997654321+101++user-42+sipuni-secret-key")
      .digest("hex")
    expect(body.get("hash")).toBe(expectedHash)
  })

  it.each([
    [{ success: false, message: "Недостаточно средств" }, { success: false, detail: "Sipuni: Недостаточно средств" }],
    [{ error: "wrong hash" }, { success: false, detail: "Sipuni: wrong hash" }],
    [{ success: false }, { success: false, detail: "Sipuni qo'ng'iroqni rad etdi" }],
    [{ success: true, id: "order-1" }, { success: true, externalCallId: "order-1" }],
  ])("reads the HTTP 200 answer %j of Sipuni", async (body, expected) => {
    const { originateSipuniCall } = await import("@/lib/server/telephony/sipuni.adapter")
    mocks.fetch.mockResolvedValue(new Response(JSON.stringify(body), { status: 200 }))

    await expect(
      originateSipuniCall({
        accountId: "sip-sipuni-uz",
        credentials: {
          pbxType: "sipuni",
          countryCode: "UZ",
          phoneNumber: "+998901112233",
          sipuniUser: "user-42",
          sipnumber: "101",
          sipnumber2: null,
          callerId: null,
        },
        secrets: { sipuniSecret: "sipuni-secret-key", webhookSecret: "webhook-secret-value" },
        phoneNumber: "+998997654321",
      }),
    ).resolves.toMatchObject(expected)
  })

  it("normalizes Sipuni incoming webhook events", async () => {
    const { normalizeSipuniWebhook } = await import("@/lib/server/telephony/sipuni.adapter")
    const result = normalizeSipuniWebhook(
      {
        type: "incoming",
        from: "+998901234567",
        to: "+998901112233",
        callId: "call-100",
        duration: "42",
        record_url: "https://sipuni.com/records/abc.mp3",
        timestamp: 1_700_000_000,
      },
      "sip-sipuni-uz"
    )
    expect(result).toEqual({
      accountId: "sip-sipuni-uz",
      eventId: "call-100",
      externalCallId: "call-100",
      type: "call.inbound",
      direction: "in",
      phoneNumber: "+998901234567",
      durationSeconds: 42,
      occurredAt: new Date(1_700_000_000_000).toISOString(),
      recordingUrl: "https://sipuni.com/records/abc.mp3",
    })
  })

  it.each([
    // Holat yo'nalishni yashirmaydi: mijoz raqami har doim tashqi tomondagi raqam.
    [
      { direction: "incoming", status: "answered", from: "+998901234567", to: "101" },
      { type: "call.answered", direction: "in", phoneNumber: "+998901234567" },
    ],
    [
      { direction: "incoming", status: "missed", from: "+998901234567", to: "101" },
      { type: "call.missed", direction: "in", phoneNumber: "+998901234567" },
    ],
    [
      { direction: "outgoing", status: "missed", from: "101", to: "+998901234567" },
      { type: "call.outbound", direction: "out", phoneNumber: "+998901234567" },
    ],
    [
      { direction: "outgoing", status: "completed", from: "101", to: "+998901234567" },
      { type: "call.completed", direction: "out", phoneNumber: "+998901234567" },
    ],
    // Sipuni rasmiy formati (event 1/2/3, src_num/dst_num)
    [
      { event: "1", src_type: "1", src_num: "998901234567", dst_type: "2", dst_num: "101" },
      { type: "call.inbound", direction: "in", phoneNumber: "998901234567" },
    ],
    [
      {
        event: "2",
        status: "ANSWER",
        src_type: "1",
        src_num: "998901234567",
        dst_type: "2",
        dst_num: "101",
        call_answer_timestamp: "1700000010",
        timestamp: "1700000052",
        call_record_link: "https://sipuni.com/records/abc.mp3",
      },
      {
        type: "call.completed",
        direction: "in",
        phoneNumber: "998901234567",
        durationSeconds: 42,
        recordingUrl: "https://sipuni.com/records/abc.mp3",
      },
    ],
    [
      {
        event: "2",
        status: "NOANSWER",
        src_type: "1",
        src_num: "998901234567",
        dst_num: "101",
        call_answer_timestamp: "0",
        timestamp: "1700000052",
      },
      { type: "call.missed", direction: "in", phoneNumber: "998901234567", durationSeconds: undefined },
    ],
    [
      { event: "2", status: "BUSY", src_type: "2", src_num: "101", dst_type: "1", dst_num: "998901234567" },
      { type: "call.outbound", direction: "out", phoneNumber: "998901234567" },
    ],
  ])("resolves the customer and direction of Sipuni event %j", async (raw, expected) => {
    const { normalizeSipuniWebhook } = await import("@/lib/server/telephony/sipuni.adapter")
    expect(normalizeSipuniWebhook({ call_id: "call-300", ...raw }, "sip-sipuni-uz")).toMatchObject(expected)
  })

  it("ignores Sipuni internal calls, which have no customer", async () => {
    const { normalizeSipuniWebhook } = await import("@/lib/server/telephony/sipuni.adapter")
    expect(
      normalizeSipuniWebhook(
        { call_id: "call-400", event: "1", src_type: "2", src_num: "101", dst_type: "2", dst_num: "102" },
        "sip-sipuni-uz"
      )
    ).toBeNull()
  })

  it("returns null for Sipuni webhook with unknown direction", async () => {
    const { normalizeSipuniWebhook } = await import("@/lib/server/telephony/sipuni.adapter")
    const result = normalizeSipuniWebhook(
      {
        type: "unknown_event",
        from: "+998901234567",
        callId: "call-200",
      },
      "sip-sipuni-uz"
    )
    expect(result).toBeNull()
  })
})
