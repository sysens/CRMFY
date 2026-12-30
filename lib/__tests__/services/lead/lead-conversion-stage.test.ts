import { beforeEach, describe, expect, it, vi } from "vitest"

import type { AuthenticatedContext } from "@/lib/server/api-handler"

const mocks = vi.hoisted(() => ({ findById: vi.fn(), isValidLeadStage: vi.fn() }))

vi.mock("@/lib/server/db", () => ({ prisma: {} }))
vi.mock("@/lib/server/redis", () => ({ redis: {} }))
vi.mock("@/lib/server/queue", () => ({ createQueue: vi.fn() }))
vi.mock("@/lib/server/realtime", () => ({ broadcastRealtime: vi.fn() }))
vi.mock("@/lib/server/contacts", () => ({ getWorkspacePhoneCountry: vi.fn(async () => "UZ") }))
vi.mock("@/lib/server/permissions", () => ({ hasPermissionForAuth: vi.fn(async () => true) }))
vi.mock("@/lib/server/services/lead.service", () => ({ leadService: { findById: mocks.findById } }))
vi.mock("@/lib/server/lead-stages", () => ({
  normalizeLeadStageId: (value?: string | null) => value ?? null,
  isConversionLeadStage: vi.fn(async (_workspaceId: string, stageId?: string) => stageId === "stage_won"),
  isValidLeadStage: mocks.isValidLeadStage,
}))

import { LEAD_CONVERSION_REQUIRED_ERROR, leadManagementService } from "@/lib/server/services/lead-management.service"

const auth = {
  user: { id: "user-1" },
  workspace: { id: "ws-1" },
  membership: { role: "admin" },
} as unknown as AuthenticatedContext

describe("LeadManagementService — won turidagi bosqich", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // Konvertatsiya tekshiruvidan keyingi birinchi to'siq
    mocks.isValidLeadStage.mockResolvedValue(false)
  })

  it("lidni bitim yaratmasdan won bosqichiga qo'shib yoki o'tkazib bo'lmaydi", async () => {
    mocks.findById.mockResolvedValue({ id: "lead-1", status: "stage_new" })

    await expect(leadManagementService.createLead(auth, { status: "stage_won" })).rejects.toThrow(
      LEAD_CONVERSION_REQUIRED_ERROR
    )
    await expect(leadManagementService.updateLead(auth, "lead-1", { status: "stage_won" })).rejects.toThrow(
      LEAD_CONVERSION_REQUIRED_ERROR
    )
  })

  it("allaqachon won bosqichida turgan lidni tahrirlash konvertatsiya xatosini bermaydi", async () => {
    mocks.findById.mockResolvedValue({ id: "lead-1", status: "stage_won" })

    await expect(leadManagementService.updateLead(auth, "lead-1", { status: "stage_won" })).rejects.toThrow(
      "Lead bosqichi topilmadi"
    )
  })
})
