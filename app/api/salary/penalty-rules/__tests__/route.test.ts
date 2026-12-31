import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({ upsertPenaltyRule: vi.fn() }))

vi.mock("@/lib/server/api-handler", () => ({
  withAuth: (handler: (req: NextRequest, auth: unknown) => unknown) => (req: NextRequest) =>
    handler(req, { user: { id: "boss" }, workspace: { id: "ws-1" }, member: { role: "admin" } }),
}))
vi.mock("@/lib/server/permissions", () => ({ hasPermissionForAuth: vi.fn(async () => true) }))
vi.mock("@/lib/server/services/salary.service", () => ({
  getPenaltyRules: vi.fn(),
  upsertPenaltyRule: mocks.upsertPenaltyRule,
}))

import { POST } from "@/app/api/salary/penalty-rules/route"

const rule = { code: "LATE_5MIN", label: "5+ daqiqa kech kelish", amountCents: 2_000_000, thresholdMinutes: 5, enabled: true }
const post = (patch: Record<string, unknown>) =>
  (POST as unknown as (req: NextRequest) => Promise<Response>)(
    new NextRequest("http://localhost/api/salary/penalty-rules", { method: "POST", body: JSON.stringify({ ...rule, ...patch }) })
  )

describe("POST /api/salary/penalty-rules", () => {
  beforeEach(() => vi.clearAllMocks())

  it.each([
    [{ code: "NEW_ONE" }, "Noma'lum shtraf qoidasi"],
    [{ label: " " }, "Tavsifni kiriting"],
    [{ amountCents: -100 }, "Shtraf summasi manfiy bo'lishi mumkin emas"],
    [{ thresholdMinutes: -3 }, "Daqiqa manfiy bo'lishi mumkin emas"],
    [{ thresholdMinutes: 3_000_000_000 }, "Daqiqa 1440 dan oshmasin"],
    [{ amountCents: null }, "Shtraf summasini kiriting"],
    [{ thresholdMinutes: null }, "Kechikish chegarasini daqiqada kiriting yoki \"Yoqilgan\" belgisini o'chiring"],
  ])("tells the user what is wrong with %o", async (patch, message) => {
    const res = await post(patch)

    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe(message)
    expect(mocks.upsertPenaltyRule).not.toHaveBeenCalled()
  })

  it.each([{ code: "ABSENT" }, { code: "EARLY_LEAVE" }, { enabled: false }])("saves %o without a threshold", async (patch) => {
    mocks.upsertPenaltyRule.mockResolvedValue(rule)

    expect((await post({ ...patch, thresholdMinutes: null })).status).toBe(200)
    expect(mocks.upsertPenaltyRule).toHaveBeenCalledWith(expect.objectContaining({ workspaceId: "ws-1", thresholdMinutes: null }))
  })
})
