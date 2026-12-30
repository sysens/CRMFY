import { NextRequest } from "next/server"
import { describe, expect, it, vi } from "vitest"

const { updateDeal } = vi.hoisted(() => ({ updateDeal: vi.fn() }))

vi.mock("@/lib/server/db", () => ({ prisma: {} }))
vi.mock("@/lib/server/api-handler", () => ({
  withAuth:
    (handler: (req: NextRequest, auth: unknown, params: unknown) => Promise<Response>) => (req: NextRequest) =>
      handler(req, { user: { id: "user_1" }, workspace: { id: "ws_1" } }, { id: "deal_1" }),
}))
vi.mock("@/lib/server/permissions", () => ({
  hasResourceActionForAuth: vi.fn(async () => true),
  canAccessEntity: vi.fn(async () => true),
}))
vi.mock("@/lib/server/custom-fields", () => ({
  getCustomFieldValidationMessage: () => "\"Pasport\" maydoni majburiy",
}))
vi.mock("@/lib/server/services/deal/deal.serializer", () => ({ serializeDeal: vi.fn() }))
vi.mock("@/lib/server/services/deal/deal.service", () => ({
  dealService: { findById: vi.fn(async () => ({ id: "deal_1", ownerId: "user_1" })) },
}))
vi.mock("@/lib/server/services/deal-management.service", () => ({
  DEAL_VERSION_CONFLICT_ERROR: "conflict",
  dealManagementService: { updateDeal },
}))

import { PATCH } from "../route"

const patch = () =>
  (PATCH as unknown as (req: NextRequest) => Promise<Response>)(
    new NextRequest("http://localhost/api/deals/deal_1", { method: "PATCH", body: JSON.stringify({ title: "Bitim" }) })
  )

const namedError = (name: string, message: string) => Object.assign(new Error(message), { name })

describe("PATCH /api/deals/[id]", () => {
  it("rad etish sababini 400 bilan qaytaradi", async () => {
    updateDeal.mockRejectedValueOnce(new Error("Stage not found"))
    const stage = await patch()
    expect([stage.status, await stage.json()]).toEqual([400, { error: "Stage not found" }])

    updateDeal.mockRejectedValueOnce(namedError("CustomFieldValidationError", "required"))
    const field = await patch()
    expect([field.status, await field.json()]).toEqual([400, { error: "\"Pasport\" maydoni majburiy" }])
  })

  it("ichki xato matnini mijozga chiqarmaydi", async () => {
    const internal = namedError("PrismaClientKnownRequestError", "Invalid `prisma.deal.updateMany()` invocation")
    updateDeal.mockRejectedValueOnce(internal)
    await expect(patch()).rejects.toBe(internal)
  })
})
