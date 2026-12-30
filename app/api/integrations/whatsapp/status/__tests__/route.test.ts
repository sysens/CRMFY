import { expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const findAccount = vi.hoisted(() => vi.fn())

vi.mock("@/lib/server/auth", () => ({
  getAuth: async () => ({ workspace: { id: "ws-1" }, user: { id: "admin-1" }, membership: { role: "admin" } }),
}))
vi.mock("@/lib/server/csrf", () => ({ validateCsrfToken: async () => ({ valid: true }) }))
vi.mock("@/lib/server/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/server/monitoring/activity-alerts", () => ({ notifyIntegrationActivity: vi.fn(async () => {}) }))
vi.mock("@/lib/server/permissions", () => ({ hasIntegrationSettingsAccessForAuth: async () => true }))
vi.mock("@/app/api/integrations/_lib/channel-account-lifecycle", () => ({ softDisconnectChannelAccount: vi.fn() }))
vi.mock("@/lib/server/whatsapp-accounts", () => ({
  findWhatsAppCloudAccountForWorkspace: findAccount,
  getWhatsAppCloudPhoneNumber: () => null,
}))

import { GET } from "@/app/api/integrations/whatsapp/status/route"

// Ulanmagan holat xato emas: sozlamalar sahifasi har ochilganda konsolga 404 yozilmasin
it.each([null, { id: "wa-1", name: "WhatsApp", status: "disconnected" }])("answers 200 without an account: %j", async (row) => {
  findAccount.mockResolvedValue(row)

  const response = await GET(new NextRequest("http://localhost/api/integrations/whatsapp/status"))

  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({
    account: null,
    webhookUrl: expect.stringMatching(/\/api\/public\/whatsapp\/webhook$/),
  })
})
