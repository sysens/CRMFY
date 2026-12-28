import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  channelAccountFindFirst: vi.fn(),
  channelAccountFindMany: vi.fn(),
  dealFindFirst: vi.fn(),
  contactFindFirst: vi.fn(),
  conversationUpsert: vi.fn(),
  messageUpsert: vi.fn(),
  decryptSecret: vi.fn(),
  getWorkspaceSettings: vi.fn(),
  emitEvent: vi.fn(),
  recordTimelineEvent: vi.fn(),
  fetch: vi.fn(),
}))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    channelAccount: { findFirst: mocks.channelAccountFindFirst, findMany: mocks.channelAccountFindMany },
    deal: { findFirst: mocks.dealFindFirst },
    contact: { findFirst: mocks.contactFindFirst },
    conversation: { upsert: mocks.conversationUpsert },
    message: { upsert: mocks.messageUpsert },
  },
}))

vi.mock("@/lib/server/crypto", () => ({ decryptSecret: mocks.decryptSecret }))
vi.mock("@/lib/server/events", () => ({
  emitEvent: mocks.emitEvent,
  recordTimelineEvent: mocks.recordTimelineEvent,
}))
vi.mock("@/lib/server/workspace-settings", () => ({ getWorkspaceSettings: mocks.getWorkspaceSettings }))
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
    mocks.messageUpsert.mockResolvedValue({ id: "msg-1" })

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
    mocks.messageUpsert.mockResolvedValue({ id: "msg-1" })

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
