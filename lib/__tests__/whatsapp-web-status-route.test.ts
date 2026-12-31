import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  findAccount: vi.fn(),
  serviceConfigured: vi.fn(),
  serviceHealthy: vi.fn(),
}))

vi.mock("@/lib/server/auth", () => ({
  getAuth: vi.fn(async () => ({
    user: { id: "user-1" },
    workspace: { id: "ws-1" },
    membership: { role: "admin" },
  })),
}))
vi.mock("@/lib/server/permissions", () => ({
  hasIntegrationSettingsAccessForAuth: vi.fn(async () => true),
}))
vi.mock("@/lib/server/services/conversation.repository", () => ({ findWorkspaceInboxRoutingMode: vi.fn() }))
vi.mock("@/lib/server/whatsapp-accounts", () => ({ findWhatsAppWebAccountForUser: mocks.findAccount }))
vi.mock("@/lib/server/whatsapp-service", () => ({
  isWhatsAppServiceConfigured: mocks.serviceConfigured,
  checkWhatsAppServiceHealth: mocks.serviceHealthy,
}))

import { GET } from "@/app/api/integrations/whatsapp-web/status/route"

const getStatus = async () =>
  (await GET(new NextRequest("http://localhost/api/integrations/whatsapp-web/status"))).json()

describe("WhatsApp Web status route", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.serviceConfigured.mockReturnValue(true)
    mocks.findAccount.mockResolvedValue({
      id: "acc-1",
      name: "WhatsApp",
      status: "connected",
      createdAt: new Date("2026-01-01T00:00:00Z"),
      whatsappSession: {
        status: "connected",
        qrCode: null,
        phoneNumber: null,
        connectedJid: "998901234567:12@s.whatsapp.net",
        connectedName: "Ali",
      },
    })
  })

  it("returns the connected number without the device suffix", async () => {
    mocks.serviceHealthy.mockResolvedValue(true)

    expect(await getStatus()).toMatchObject({
      connected: true,
      status: "connected",
      account: { phoneNumber: "+998901234567" },
    })
  })

  it("does not report a connection while the WhatsApp service is down", async () => {
    mocks.serviceHealthy.mockResolvedValue(false)

    expect(await getStatus()).toMatchObject({ connected: false, status: "service_unavailable" })
  })

  it("does not ask a service that is not configured", async () => {
    mocks.serviceConfigured.mockReturnValue(false)

    expect(await getStatus()).toMatchObject({ connected: true })
    expect(mocks.serviceHealthy).not.toHaveBeenCalled()
  })
})
