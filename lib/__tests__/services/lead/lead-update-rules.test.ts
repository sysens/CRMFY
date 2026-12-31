import { beforeEach, describe, expect, it, vi } from "vitest"

import type { AuthenticatedContext } from "@/lib/server/api-handler"

const mocks = vi.hoisted(() => ({
  findById: vi.fn(),
  update: vi.fn(async (_id: string, _workspaceId: string, data: object) => ({ id: "lead-1", ...data })),
  moveWithinColumn: vi.fn(),
  assignLeadLinksToOwner: vi.fn(),
  leadHasLiveDeal: vi.fn(),
  findLeadStatusRecord: vi.fn(),
  hasPermission: vi.fn(),
  emitEvent: vi.fn(),
}))

vi.mock("@/lib/server/db", () => ({ prisma: {} }))
vi.mock("@/lib/server/redis", () => ({ redis: {} }))
vi.mock("@/lib/server/queue", () => ({ createQueue: vi.fn() }))
vi.mock("@/lib/server/cache", () => ({ bumpDashboardCacheVersion: vi.fn(async () => undefined) }))
vi.mock("@/lib/server/realtime", () => ({ broadcastRealtime: vi.fn(async () => undefined) }))
vi.mock("@/lib/server/events", () => ({
  emitEvent: mocks.emitEvent,
  recordTimelineEvent: vi.fn(),
  LEAD_STATUS_CHANGED_EVENT: "lead.status_changed",
}))
vi.mock("@/lib/server/contacts", () => ({ getWorkspacePhoneCountry: vi.fn(async () => "UZ") }))
vi.mock("@/lib/server/permissions", () => ({
  hasPermissionForAuth: mocks.hasPermission,
  canAccessEntity: async (auth: { user: { id: string } }, lead: { ownerId?: string | null }) =>
    (await mocks.hasPermission()) || lead.ownerId === auth.user.id,
}))
vi.mock("@/lib/server/entity-preferences", () => ({
  resolveEducationPreference: vi.fn(),
  resolveServiceTypeContext: vi.fn(async () => ({ id: null, key: "general" })),
}))
vi.mock("@/lib/server/lead-stages", () => ({
  ADMIN_ONLY_LEAD_STAGE_IDS: new Set(["UNASSIGNED"]),
  normalizeLeadStageId: (value?: string | null) => value ?? null,
  isConversionLeadStage: vi.fn(async () => false),
  isValidLeadStage: vi.fn(async () => true),
}))
vi.mock("@/lib/server/services/deal/owner-eligibility", () => ({
  assertMemberCanOwnEntity: vi.fn(),
  canMemberOwnEntity: vi.fn(),
}))
vi.mock("@/lib/server/services/org-structure", () => ({
  orgStructureService: { getWorkspaceRootOrgUnitId: vi.fn(async () => "org-1"), resolveMembershipOrgUnitId: vi.fn() },
}))
vi.mock("@/lib/server/services/lead-distribution.repository", () => ({
  assignLeadLinksToOwner: mocks.assignLeadLinksToOwner,
}))
vi.mock("@/lib/server/services/lead.repository", () => ({
  findWorkspaceMember: vi.fn(async () => ({ orgUnitId: "org-filial" })),
  findLeadStatusRecord: mocks.findLeadStatusRecord,
  leadHasLiveDeal: mocks.leadHasLiveDeal,
}))
vi.mock("@/lib/server/services/lead.service", () => ({
  leadService: { findById: mocks.findById, update: mocks.update, moveWithinColumn: mocks.moveWithinColumn },
}))

import {
  LEAD_HAS_DEAL_ERROR,
  LEAD_INVALID_PHONE_ERROR,
  LEAD_REORDER_FORBIDDEN_ERROR,
  leadManagementService,
} from "@/lib/server/services/lead-management.service"

const auth = {
  user: { id: "user-1" },
  workspace: { id: "ws-1" },
  membership: { role: "custom" },
} as unknown as AuthenticatedContext
const stored = { id: "lead-1", status: "UNASSIGNED", phone: null, contactId: "contact-1", ownerId: null }
const savedData = () => mocks.update.mock.lastCall?.[2]

describe("LeadManagementService.updateLead", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.hasPermission.mockResolvedValue(true)
    mocks.findById.mockResolvedValue(stored)
  })

  it("rahbar tahriri egasiz lidni unga o'tkazmaydi", async () => {
    await leadManagementService.updateLead(auth, "lead-1", { title: "Yangi nom" })

    expect(savedData()).toMatchObject({ title: "Yangi nom", ownerId: undefined, status: undefined })
    expect(mocks.assignLeadLinksToOwner).not.toHaveBeenCalled()
  })

  it("mas'ul tanlansa lid Saralanmaganlardan chiqadi, filiali va suhbati ham xodimga o'tadi", async () => {
    await leadManagementService.updateLead(auth, "lead-1", { ownerId: "operator" })

    expect(savedData()).toMatchObject({ ownerId: "operator", orgUnitId: "org-filial", status: "NEW" })
    expect(mocks.assignLeadLinksToOwner).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      leadId: "lead-1",
      contactId: "contact-1",
      userId: "operator",
    })
    expect(mocks.emitEvent).toHaveBeenCalledWith(expect.objectContaining({ name: "lead.status_changed", entityId: "lead-1" }))
  })

  it("noto'g'ri yangi telefon rad etiladi, o'zgarmagan eskisi esa tahrirga xalaqit bermaydi", async () => {
    await expect(leadManagementService.updateLead(auth, "lead-1", { phone: "123" })).rejects.toThrow(
      LEAD_INVALID_PHONE_ERROR
    )
    expect(mocks.update).not.toHaveBeenCalled()

    mocks.findById.mockResolvedValue({ ...stored, phone: "123" })
    await leadManagementService.updateLead(auth, "lead-1", { title: "Ali", phone: "123" })
    expect(savedData()).toMatchObject({ title: "Ali", phone: undefined })
  })

  it("yuborilmagan ism qismi saqlanganidan olinadi, ikkalasi tozalansa umumiy ism ham tozalanadi", async () => {
    mocks.findById.mockResolvedValue({ ...stored, firstName: "Olim", lastName: "Karimov" })
    await leadManagementService.updateLead(auth, "lead-1", { lastName: "Valiyev" })
    expect(savedData()).toMatchObject({ firstName: undefined, lastName: "Valiyev", name: "Olim Valiyev" })

    await leadManagementService.updateLead(auth, "lead-1", { firstName: null, lastName: null })
    expect(savedData()).toMatchObject({ firstName: null, lastName: null, name: null })
  })

  it("bitimi bor lid qaytadan ochilmaydi, bitimi o'chirilgani ochiladi", async () => {
    mocks.findById.mockResolvedValue({ ...stored, status: "CONVERTED", ownerId: "user-1" })
    mocks.leadHasLiveDeal.mockResolvedValueOnce(true).mockResolvedValueOnce(false)

    await expect(leadManagementService.updateLead(auth, "lead-1", { status: "NEW" })).rejects.toThrow(LEAD_HAS_DEAL_ERROR)
    expect(mocks.update).not.toHaveBeenCalled()
    await leadManagementService.updateLead(auth, "lead-1", { status: "NEW" })
    expect(savedData()).toMatchObject({ status: "NEW" })
  })
})

describe("LeadManagementService.moveLeadWithinColumn", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.hasPermission.mockResolvedValue(false)
  })

  it("faqat ko'chirilayotgan lidga huquq talab qiladi", async () => {
    const position = { afterLeadId: "birovniki", pipelineId: "p-1" }
    mocks.findLeadStatusRecord.mockResolvedValueOnce({ status: "stage_a", ownerId: "user-1" })
    await leadManagementService.moveLeadWithinColumn(auth, "lead-1", position)
    expect(mocks.moveWithinColumn).toHaveBeenCalledWith("lead-1", "ws-1", "stage_a", position)

    mocks.moveWithinColumn.mockClear()
    mocks.findLeadStatusRecord.mockResolvedValueOnce({ status: "stage_a", ownerId: "user-2" })
    await expect(leadManagementService.moveLeadWithinColumn(auth, "lead-2", position)).rejects.toThrow(
      LEAD_REORDER_FORBIDDEN_ERROR
    )
    expect(mocks.moveWithinColumn).not.toHaveBeenCalled()
  })
})
