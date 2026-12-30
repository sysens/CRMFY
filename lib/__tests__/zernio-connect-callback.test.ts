import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ finalize: vi.fn(), listAccounts: vi.fn() }))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    channelAccount: { findFirst: vi.fn(async () => ({ id: "ca-1", accessTokenEncrypted: "key" })) },
    channelAccountMember: { upsert: vi.fn() },
  },
}))
vi.mock("@/lib/server/crypto", () => ({ decryptSecret: (value: string) => value }))
vi.mock("@/lib/server/logger", () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))
vi.mock("@/lib/server/app-url", () => ({ getAppUrlBase: () => "https://crm.test" }))
vi.mock("@/lib/server/zernio-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/zernio-client")>()),
  listAccounts: mocks.listAccounts,
}))
vi.mock("@/lib/server/monitoring/activity-alerts", () => ({ notifyIntegrationActivity: vi.fn(async () => {}) }))
vi.mock("@/lib/server/zernio-connect-token", () => ({
  consumeZernioConnectToken: vi.fn(async () => ({
    platform: "instagram",
    workspaceId: "ws-1",
    userId: "u-1",
    channelAccountId: "ca-1",
  })),
}))
vi.mock("@/lib/server/zernio-inbox-sync", () => ({ syncConnectedZernioInboxes: vi.fn(async () => {}) }))
vi.mock("@/app/api/integrations/_lib/zernio-account", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/app/api/integrations/_lib/zernio-account")>()),
  finalizeZernioConnection: mocks.finalize,
}))

import { GET } from "@/app/api/integrations/zernio/callback/route"
import { ZernioApiError } from "@/lib/server/zernio-client"

const other = { _id: "z-other", username: "other_shop" }
const mine = { _id: "z-mine", accountId: "ig-1", username: "my_shop" }

async function callback(query: string) {
  const response = await GET(
    new NextRequest(`https://crm.test/api/integrations/zernio/callback?platform=instagram&crmfy_connect_token=t&${query}`)
  )
  return new URL(response.headers.get("location") ?? "").searchParams
}

describe("Zernio connect callback", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.listAccounts.mockResolvedValue({ accounts: [other, mine] })
    mocks.finalize.mockResolvedValue({ ok: true, account: { id: "ca-1" } })
  })

  it("reports a cancelled connection instead of binding an existing account", async () => {
    const result = await callback("error=oauth_denied&error_message=%3Cb%3Eraw%3C%2Fb%3E")

    // Without the tab the settings page opens elsewhere and the message is never shown.
    expect(result.get("tab")).toBe("integrations")
    expect(result.get("zernio")).toBe("error")
    expect(result.get("message")).toBe("Ulash bekor qilindi yoki kerakli ruxsat berilmadi")
    expect(mocks.finalize).not.toHaveBeenCalled()
  })

  it.each([
    ["one neutral text", 500, {}, "Zernio'ga ulanib bo'lmadi"],
    ["how to pay when the free limit is used up", 402, { code: "PAYMENT_REQUIRED" }, "to'lov usulini qo'shishingiz kerak"],
  ])("shows %s instead of Zernio's own answer", async (_case, status, data, expected) => {
    mocks.listAccounts.mockRejectedValue(new ZernioApiError(status, data, "Zernio API error: raw provider text"))

    const message = (await callback("accountId=z-mine")).get("message")

    expect(message).toContain(expected)
    expect(message).not.toContain("raw provider text")
  })

  it("refuses to guess when the connected account is not in the list", async () => {
    const result = await callback("connected=instagram&accountId=z-unknown&username=somebody")

    expect(result.get("zernio")).toBe("error")
    expect(mocks.finalize).not.toHaveBeenCalled()
  })

  it.each(["accountId=z-mine", "accountId=ig-1", "username=my_shop"])("binds the account named by %s", async (query) => {
    expect((await callback(query)).get("zernio")).toBe("success")
    expect(mocks.finalize).toHaveBeenCalledWith(expect.objectContaining({ connected: mine }))
  })
})
