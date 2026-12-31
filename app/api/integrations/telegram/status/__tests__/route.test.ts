import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  findForUser: vi.fn(),
  getMe: vi.fn(),
  abandon: vi.fn(),
  disconnect: vi.fn(),
  reset: vi.fn(),
}))

vi.mock("@/lib/server/auth", () => ({
  getAuth: async () => ({ workspace: { id: "ws-1" }, user: { id: "admin-1" }, membership: { role: "admin" } }),
}))
vi.mock("@/lib/server/csrf", () => ({ validateCsrfToken: async () => ({ valid: true }) }))
vi.mock("@/lib/server/db", () => ({ prisma: { channelAccount: { update: vi.fn() } } }))
vi.mock("@/lib/server/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/server/monitoring/activity-alerts", () => ({ notifyIntegrationActivity: vi.fn(async () => {}) }))
vi.mock("@/lib/server/permissions", () => ({ hasIntegrationSettingsAccessForAuth: async () => true }))
vi.mock("@/lib/server/telegram-accounts", () => ({
  findTelegramAccountForUser: mocks.findForUser,
  unlinkTelegramAccountFromUser: vi.fn(async () => ({ remainingMemberCount: 0 })),
}))
vi.mock("@/lib/server/telegram-client", () => ({
  activateTelegramClient: vi.fn(),
  disconnectTelegramClient: mocks.disconnect,
  getMe: mocks.getMe,
}))
vi.mock("@/lib/server/telegram/auth/handlers/utils", () => ({
  abandonPendingTelegramLogin: mocks.abandon,
  getRedisValue: async () => null,
  isPendingTelegramLoginStale: () => false,
  REDIS_KEY_PREFIX: "tg_client:",
  REDIS_SESSION_ID_PREFIX: "tg_session_id:",
  resetTelegramAuthState: mocks.reset,
}))

import { DELETE, GET } from "@/app/api/integrations/telegram/status/route"

function account(status: string) {
  return {
    id: "tg-1",
    name: "Ali",
    status,
    createdAt: new Date(0),
    telegramSession: { phone: "+998901112233", status, connectedUserId: "7", connectedFirstName: "Ali" },
  }
}

async function getStatus() {
  const response = await GET(new NextRequest("http://localhost/api/integrations/telegram/status"))
  return { status: response.status, body: await response.json() }
}

describe("GET /api/integrations/telegram/status", () => {
  beforeEach(() => vi.clearAllMocks())

  it("only looks for the admin's own account", async () => {
    mocks.findForUser.mockResolvedValue(null)

    // Ulanmagan holat xato emas: sozlamalar sahifasi har ochilganda konsolga 404 yozilmasin
    expect(await getStatus()).toEqual({ status: 200, body: { connected: false, account: null, connectBlockReason: null } })
    expect(mocks.findForUser.mock.calls).toEqual([["ws-1", "admin-1"]])
  })

  it("reports offline with the reason when the live check fails", async () => {
    mocks.findForUser.mockResolvedValue(account("active"))
    mocks.getMe.mockRejectedValue(new Error("Telegram getMe timed out after 20000ms"))

    const { body } = await getStatus()

    expect(body).toMatchObject({ account: { status: "active" }, connectedUser: { firstName: "Ali" }, isOnline: false })
    expect(body.connectionError).toContain("kechikdi")
  })

  it("shows a login that finished while its pending state was being dropped", async () => {
    mocks.findForUser.mockResolvedValueOnce(account("pending_code")).mockResolvedValueOnce(account("active"))
    mocks.getMe.mockRejectedValue(new Error("timeout"))

    const { body } = await getStatus()

    expect(mocks.abandon).toHaveBeenCalledWith("tg-1")
    expect(body.account.status).toBe("active")
  })
})

describe("DELETE /api/integrations/telegram/status", () => {
  beforeEach(() => vi.clearAllMocks())

  it("logs out before the saved session is cleared and says when that failed", async () => {
    mocks.findForUser.mockResolvedValue(account("active"))
    const disconnect = async () => {
      const response = await DELETE(new NextRequest("http://localhost/api/integrations/telegram/status", { method: "DELETE" }))
      return response.json()
    }

    mocks.disconnect.mockResolvedValue(undefined)
    expect(await disconnect()).toEqual({ success: true, mode: "deactivated" })
    expect(mocks.disconnect).toHaveBeenCalledWith("tg-1", true)
    expect(mocks.disconnect.mock.invocationCallOrder[0]).toBeLessThan(mocks.reset.mock.invocationCallOrder[0] ?? 0)

    mocks.disconnect.mockRejectedValue(new Error("Telegram service is not running"))
    expect((await disconnect()).message).toContain("Qurilmalar")
    expect(mocks.reset).toHaveBeenCalledTimes(2)
  })
})
