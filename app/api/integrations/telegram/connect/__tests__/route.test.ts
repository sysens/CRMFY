import { NextRequest } from "next/server"
import { beforeEach, expect, it, vi } from "vitest"

const { handleSendCode, handleVerifyCode, canEdit, routingMode } = vi.hoisted(() => ({
  handleSendCode: vi.fn(async () => ({ success: true, step: "code_sent" })),
  handleVerifyCode: vi.fn(async () => ({ success: true, step: "connected" })),
  canEdit: vi.fn(async (_auth: unknown, _action: string, _options?: { personalAccount?: boolean }) => true),
  routingMode: vi.fn(async () => "per_user"),
}))

vi.mock("@/lib/server/auth", () => ({
  getAuth: vi.fn(async () => ({ user: { id: "u-1" }, workspace: { id: "ws-1" }, membership: { role: "admin" } })),
}))
vi.mock("@/lib/server/csrf", () => ({ validateCsrfToken: vi.fn(async () => ({ valid: true })) }))
vi.mock("@/lib/server/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/server/monitoring/activity-alerts", () => ({ notifyIntegrationActivity: vi.fn(async () => {}) }))
vi.mock("@/lib/server/permissions", () => ({ hasIntegrationSettingsAccessForAuth: canEdit }))
vi.mock("@/lib/server/services/conversation.repository", () => ({ findWorkspaceInboxRoutingMode: routingMode }))
vi.mock("@/lib/server/telegram-accounts", () => ({ findTelegramAccountByIdForUser: vi.fn() }))
vi.mock("@/lib/server/telegram/auth/handlers/send-code", () => ({ handleSendCode }))
vi.mock("@/lib/server/telegram/auth/handlers/verify-code", () => ({ handleVerifyCode }))
vi.mock("@/lib/server/telegram/auth/handlers/verify-2fa", () => ({ handleVerify2FA: vi.fn() }))
vi.mock("@/lib/server/telegram/auth/handlers/utils", () => ({ abandonPendingTelegramLogin: vi.fn() }))

import { POST } from "@/app/api/integrations/telegram/connect/route"

const post = (body: object) =>
  POST(
    new NextRequest("http://localhost/api/integrations/telegram/connect", { method: "POST", body: JSON.stringify(body) })
  )

beforeEach(() => vi.clearAllMocks())

it.each([
  [{ step: "send_code", phone: "abcdef" }, "Telefon raqam noto'g'ri. Masalan: +998901234567"],
  [{ step: "verify_code", channelAccountId: "a-1", code: "12" }, "Tasdiqlash kodini to'liq kiriting"],
  [{ step: "unknown" }, "So'rov ma'lumotlari noto'g'ri"],
])("explains what is wrong in %o", async (body, error) => {
  const res = await post(body)

  expect(res.status).toBe(400)
  expect((await res.json()).error).toBe(error)
  expect(handleSendCode).not.toHaveBeenCalled()
})

it("still accepts a phone typed with spaces and brackets", async () => {
  const res = await post({ step: "send_code", phone: "+998 (90) 123-45-67" })

  expect(res.status).toBe(200)
  expect(handleSendCode).toHaveBeenCalledWith(expect.objectContaining({ phone: "+998 (90) 123-45-67" }))
})

it.each([
  ["centralized", 403],
  ["per_user", 200],
])("lets an employee connect a personal account in %s mode: %i", async (mode, status) => {
  canEdit.mockImplementation(async (_auth, _action, options) => options?.personalAccount === true)
  routingMode.mockResolvedValue(mode)

  const started = await post({ step: "send_code", phone: "+998901234567" })
  const verified = await post({ step: "verify_code", channelAccountId: "a-1", code: "12345" })

  expect([started.status, verified.status]).toEqual([status, status])
  if (status === 403) {
    expect((await started.json()).error).toContain("administrator ulaydi")
    expect(handleSendCode).not.toHaveBeenCalled()
    expect(handleVerifyCode).not.toHaveBeenCalled()
  }
})
