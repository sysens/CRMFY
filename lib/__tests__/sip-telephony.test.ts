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
      phoneNumber: "+998901234567",
      durationSeconds: 42,
      occurredAt: new Date(1_700_000_000_000).toISOString(),
      recordingUrl: "https://sipuni.com/records/abc.mp3",
    })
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
