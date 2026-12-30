import { beforeEach, describe, expect, it, vi } from "vitest"

import type { AuthenticatedContext } from "@/lib/server/api-handler"

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  delete: vi.fn(async () => undefined),
  broadcastRealtime: vi.fn(async () => undefined),
  invalidateEntityCache: vi.fn(async () => undefined),
}))

vi.mock("@/lib/server/db/cache", () => ({ invalidateEntityCache: mocks.invalidateEntityCache }))
vi.mock("@/lib/server/db", () => ({ prisma: {} }))
vi.mock("@/lib/server/redis", () => ({ redis: {} }))
vi.mock("@/lib/server/queue", () => ({ createQueue: vi.fn() }))
vi.mock("@/lib/server/cache", () => ({ bumpDashboardCacheVersion: vi.fn(async () => undefined) }))
vi.mock("@/lib/server/realtime", () => ({ broadcastRealtime: mocks.broadcastRealtime }))
vi.mock("@/lib/server/events", () => ({
  emitEvent: vi.fn(),
  recordTimelineEvent: vi.fn(),
  LEAD_STATUS_CHANGED_EVENT: "lead.status_changed",
}))
vi.mock("@/lib/server/contacts", () => ({ getWorkspacePhoneCountry: vi.fn(async () => "UZ") }))
vi.mock("@/lib/server/permissions", () => ({ hasPermissionForAuth: vi.fn(async () => true) }))
vi.mock("@/lib/server/custom-fields", () => ({ assertRequiredCustomFields: vi.fn(), upsertCustomFieldValues: vi.fn() }))
vi.mock("@/lib/server/entity-preferences", () => ({
  resolveServiceTypeContext: vi.fn(async () => ({ id: null, key: null })),
  resolveEducationPreference: vi.fn(async () => ({ universityId: null, facultyId: null, programId: null })),
}))
vi.mock("@/lib/server/lead-stages", () => ({
  normalizeLeadStageId: (value?: string | null) => value ?? null,
  isConversionLeadStage: vi.fn(async () => false),
  isValidLeadStage: vi.fn(async () => true),
}))
vi.mock("@/lib/server/services/deal/deal.service", () => ({ invalidateDealCaches: vi.fn() }))
vi.mock("@/lib/server/services/deal/owner-eligibility", () => ({ assertMemberCanOwnEntity: vi.fn() }))
vi.mock("@/lib/server/services/org-structure", () => ({
  orgStructureService: { getWorkspaceRootOrgUnitId: vi.fn(async () => "org-1") },
}))
vi.mock("@/lib/server/services/lead.repository", () => ({
  findWorkspaceMember: vi.fn(async () => ({ orgUnitId: "org-1" })),
  runLeadTransaction: (fn: (tx: unknown) => Promise<unknown>) => fn({}),
}))
vi.mock("@/lib/server/services/lead.service", () => ({
  leadService: { create: mocks.create, delete: mocks.delete },
}))

import {
  LEAD_INVALID_PHONE_ERROR,
  LEAD_USERNAME_SOURCE_ERROR,
  leadManagementService,
} from "@/lib/server/services/lead-management.service"

const auth = {
  user: { id: "user-1" },
  workspace: { id: "ws-1" },
  membership: { role: "admin" },
} as unknown as AuthenticatedContext

describe("LeadManagementService — yaratish va o'chirish", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.create.mockResolvedValue({ id: "lead-1", status: "NEW", contactId: null, ownerId: "user-2" })
  })

  it("mas'uli tanlangan lid Saralanmaganlar ustunida qolmaydi, mas'ulsiz yaratilgani qoladi", async () => {
    await leadManagementService.createLead(auth, { title: "Ali", status: "UNASSIGNED", ownerId: "user-2" })
    await leadManagementService.createLead(auth, { title: "Vali", status: "UNASSIGNED" })

    expect(mocks.create.mock.calls.map(([data]) => data.status)).toEqual(["NEW", "UNASSIGNED"])
  })

  it("lid bilan yaratilgan kontakt kontaktlar ro'yxatida darhol ko'rinadi", async () => {
    mocks.create.mockResolvedValue({ id: "lead-1", status: "NEW", contactId: "contact-1", ownerId: "user-2" })

    await leadManagementService.createLead(auth, { title: "Ali", ownerId: "user-2" })

    expect(mocks.invalidateEntityCache).toHaveBeenCalledWith("contacts", "ws-1")
  })

  it("noto'g'ri telefon va manbasiz username jimgina yo'qolmaydi, xato qaytadi", async () => {
    await expect(leadManagementService.createLead(auth, { title: "Ali", phone: "123" })).rejects.toThrow(
      LEAD_INVALID_PHONE_ERROR
    )
    await expect(leadManagementService.createLead(auth, { title: "Ali", username: "@ali" })).rejects.toThrow(
      LEAD_USERNAME_SOURCE_ERROR
    )
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it("o'chirilgan lid boshqa ochiq doskalarga xabar qilinadi", async () => {
    await leadManagementService.deleteLead("ws-1", { id: "lead-1", status: "NEW", ownerId: "user-2" })

    expect(mocks.delete).toHaveBeenCalledWith("lead-1", "ws-1")
    expect(mocks.broadcastRealtime).toHaveBeenCalledWith("ws-1", {
      type: "lead.updated",
      payload: expect.objectContaining({ leadId: "lead-1", status: "NEW", previousStatus: "NEW" }),
    })
  })
})
