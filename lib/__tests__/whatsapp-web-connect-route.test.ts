import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  findAccount: vi.fn(),
  accountUpdate: vi.fn(),
  sessionUpdate: vi.fn(),
  inspectAuthState: vi.fn(),
  connectWhatsApp: vi.fn(),
  disconnectWhatsApp: vi.fn(),
  canEdit: vi.fn(async (_auth: unknown, _action: string, _options?: { personalAccount?: boolean }) => true),
}))

vi.mock("@/lib/server/auth", () => ({
  getAuth: vi.fn(async () => ({
    user: { id: "user-1" },
    workspace: { id: "ws-1" },
    membership: { role: "admin" },
  })),
}))
vi.mock("@/lib/server/csrf", () => ({ validateCsrfToken: vi.fn(async () => ({ valid: true })) }))
vi.mock("@/lib/server/permissions", () => ({
  hasIntegrationSettingsAccessForAuth: mocks.canEdit,
}))
vi.mock("@/lib/server/services/conversation.repository", () => ({
  findWorkspaceInboxRoutingMode: vi.fn(async () => "centralized"),
}))
vi.mock("@/lib/server/crypto", () => ({ encryptSecret: (value: string) => `enc:${value}` }))
vi.mock("@/lib/server/logger", () => ({
  logger: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}))
vi.mock("@/lib/server/db", () => ({
  prisma: {
    channelAccount: { update: mocks.accountUpdate, create: vi.fn() },
    whatsAppSession: { update: mocks.sessionUpdate, create: vi.fn() },
  },
}))
vi.mock("@/lib/server/whatsapp-auth-state", () => ({ inspectWhatsAppAuthState: mocks.inspectAuthState }))
vi.mock("@/lib/server/whatsapp-client", () => ({ createWhatsAppClient: vi.fn(), disconnectClient: vi.fn() }))
vi.mock("@/lib/server/whatsapp-service", () => ({
  connectWhatsApp: mocks.connectWhatsApp,
  disconnectWhatsApp: mocks.disconnectWhatsApp,
  isWhatsAppServiceConfigured: () => true,
}))
vi.mock("@/lib/server/whatsapp-accounts", () => ({ findWhatsAppWebAccountForUser: mocks.findAccount }))

import { POST } from "@/app/api/integrations/whatsapp-web/connect/route"

function mockAccount(status: string) {
  const account = { id: "acc-1", name: "WhatsApp", status, whatsappSession: { status, authState: "stored" } }
  mocks.findAccount.mockResolvedValue(account)
  mocks.accountUpdate.mockResolvedValue({ ...account, status: "connecting" })
}

const connect = () =>
  POST(new NextRequest("http://localhost/api/integrations/whatsapp-web/connect", { method: "POST", body: "{}" }))

describe("WhatsApp Web connect route", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.inspectAuthState.mockReturnValue("registered")
    mocks.disconnectWhatsApp.mockResolvedValue({ success: true })
    mocks.connectWhatsApp.mockResolvedValue({ success: true })
  })

  it.each(["reconnecting", "connecting", "error"])("keeps the paired session when status is %s", async (status) => {
    mockAccount(status)

    const res = await connect()

    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ resumed: true })
    expect(mocks.disconnectWhatsApp).toHaveBeenCalledWith("acc-1", { logout: false })
    expect(mocks.sessionUpdate).toHaveBeenCalledTimes(1)
    expect(mocks.sessionUpdate).toHaveBeenCalledWith({
      where: { channelAccountId: "acc-1" },
      data: { status: "connecting", qrCode: null },
    })
    expect(mocks.connectWhatsApp).toHaveBeenCalledWith("acc-1", "ws-1")
  })

  it.each([
    ["the phone unlinked the device", "disconnected", "registered"],
    ["pairing never finished", "connecting", "unregistered"],
    ["the stored session is unreadable", "error", "corrupt"],
  ])("starts a clean QR pairing when %s", async (_case, status, authState) => {
    mockAccount(status)
    mocks.inspectAuthState.mockReturnValue(authState)

    const res = await connect()

    expect(await res.json()).toMatchObject({ resumed: false })
    // The keys are wiped, so the old linked device must leave the phone's list too.
    expect(mocks.disconnectWhatsApp).toHaveBeenCalledWith("acc-1", { logout: true })
    expect(mocks.sessionUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ authState: "enc:{}", connectedJid: null }) })
    )
  })

  it.each([
    ["resumes a paired phone", "registered", 200],
    ["refuses a new pairing", "unregistered", 403],
  ])("%s for an employee in centralized mode", async (_case, authState, status) => {
    mocks.canEdit.mockImplementation(async (_auth, _action, options) => options?.personalAccount === true)
    mockAccount("error")
    mocks.inspectAuthState.mockReturnValue(authState)

    const res = await connect()
    mocks.canEdit.mockImplementation(async () => true)

    expect(res.status).toBe(status)
    expect(mocks.disconnectWhatsApp).toHaveBeenCalledTimes(status === 200 ? 1 : 0)
    expect(mocks.sessionUpdate).toHaveBeenCalledTimes(status === 200 ? 1 : 0)
  })

  it("leaves the session untouched when the WhatsApp service is down", async () => {
    mockAccount("error")
    mocks.disconnectWhatsApp.mockRejectedValue(new Error("fetch failed"))

    const res = await connect()

    expect(res.status).toBe(503)
    expect(mocks.accountUpdate).not.toHaveBeenCalled()
    expect(mocks.sessionUpdate).not.toHaveBeenCalled()
  })
})
