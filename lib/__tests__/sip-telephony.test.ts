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
  })
})
