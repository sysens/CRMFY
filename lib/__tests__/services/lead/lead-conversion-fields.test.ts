import { beforeEach, describe, expect, it, vi } from "vitest"

import type { AuthenticatedContext } from "@/lib/server/api-handler"

const { db } = vi.hoisted(() => ({
  db: {
    $transaction: vi.fn(),
    lead: { findFirst: vi.fn(), updateMany: vi.fn(async () => ({ count: 1 })), update: vi.fn() },
    workspaceMember: { findUnique: vi.fn(async () => ({ userId: "user-1" })), findFirst: vi.fn(async () => ({ userId: "user-1" })) },
    deal: { create: vi.fn(), findFirst: vi.fn(async (): Promise<{ id: string } | null> => null) },
    task: { updateMany: vi.fn() },
    note: { updateMany: vi.fn() },
    conversation: { updateMany: vi.fn() },
  },
}))

vi.mock("@/lib/server/db", () => ({ prisma: db }))
vi.mock("@/lib/server/redis", () => ({ redis: {} }))
vi.mock("@/lib/server/queue", () => ({ createQueue: vi.fn() }))
vi.mock("@/lib/server/realtime", () => ({ broadcastRealtime: vi.fn() }))
vi.mock("@/lib/server/events", () => ({
  emitEvent: vi.fn(),
  recordTimelineEvent: vi.fn(),
  LEAD_STATUS_CHANGED_EVENT: "lead.status_changed",
}))
vi.mock("@/lib/server/contacts", () => ({ getWorkspacePhoneCountry: vi.fn(async () => "UZ") }))
vi.mock("@/lib/server/services/analytics/workspace-time-zone", () => ({
  getWorkspaceDefaultCurrency: vi.fn(async () => "UZS"),
}))
vi.mock("@/lib/server/permissions", () => ({ hasPermissionForAuth: vi.fn(async () => true) }))
vi.mock("@/lib/server/pipeline-scope", () => ({
  ensureStageScope: vi.fn(async () => ({ value: { id: "stage-1", pipelineId: "pipe-1", pipeline: { orgUnitId: "org-1" } } })),
}))
vi.mock("@/lib/server/services/deal/deal.repository", () => ({
  findStageByWorkspace: vi.fn(async () => ({ id: "stage-1", name: "Yangi", stageType: "normal" })),
}))
vi.mock("@/lib/server/services/deal/deal.service", () => ({ invalidateDealCaches: vi.fn() }))
vi.mock("@/lib/server/services/lead.service", () => ({ leadService: {} }))
vi.mock("@/lib/server/services/org-structure", () => ({
  orgStructureService: { resolveMembershipOrgUnitId: vi.fn(), getWorkspaceRootOrgUnitId: vi.fn(async () => "org-1") },
}))

const canMemberOwnEntity = vi.hoisted(() => vi.fn())
vi.mock("@/lib/server/services/deal/owner-eligibility", () => ({ assertMemberCanOwnEntity: vi.fn(), canMemberOwnEntity }))

import { ensureStageScope } from "@/lib/server/pipeline-scope"
import { LEAD_HAS_DEAL_ERROR, leadManagementService } from "@/lib/server/services/lead-management.service"

const auth = {
  user: { id: "user-1" },
  workspace: { id: "ws-1" },
  membership: { role: "admin" },
} as unknown as AuthenticatedContext

describe("LeadManagementService.convertLead", () => {
  beforeEach(() => {
    db.$transaction.mockImplementation(async (fn: (tx: typeof db) => Promise<unknown>) => fn(db))
    db.deal.create.mockResolvedValue({ id: "deal-1", pipelineId: "pipe-1", stageId: "stage-1", leadSourceId: null })
  })

  it("lidning xizmat/ta'lim tanlovini va workspace valyutasini bitimga o'tkazadi", async () => {
    const choice = { serviceTypeId: "service-1", universityId: "uni-1", facultyId: "fac-1", programId: "prog-1" }
    db.lead.findFirst.mockResolvedValue({ id: "lead-1", status: "NEW", title: null, name: "Ali", contactId: "contact-1", ownerId: "user-1", ...choice })

    await leadManagementService.convertLead(auth, "lead-1", "pipe-1", "stage-1")

    expect(db.lead.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({ serviceTypeId: true, universityId: true, facultyId: true, programId: true }),
      })
    )
    expect(db.deal.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ ...choice, currency: "UZS", title: "Bitim: Ali", boardOrder: 0 }) })
    )
  })

  it.each([
    [true, "operator"],
    [false, "user-1"],
  ])("lid mas'uli bitimga mas'ul bo'la olsa (%s), bitim %s ga beriladi", async (canOwn, dealOwner) => {
    canMemberOwnEntity.mockResolvedValue(canOwn)
    db.lead.findFirst.mockResolvedValue({ id: "lead-1", status: "NEW", title: "Ali", contactId: "contact-1", ownerId: "operator" })

    await leadManagementService.convertLead(auth, "lead-1", "pipe-1", "stage-1")

    expect(canMemberOwnEntity).toHaveBeenCalledWith("ws-1", "operator", "deals")
    expect(db.deal.create.mock.lastCall?.[0].data.ownerId).toBe(dealOwner)
    // Lid baribir operatorida qoladi: "mijozing keldi" xabari unga boradi
    expect(db.lead.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ ownerId: "operator" }) })
    )
  })

  it("lid voronkasi bosqichiga bitim ochilmaydi", async () => {
    vi.mocked(ensureStageScope).mockResolvedValueOnce({ failure: { error: "faqat bitimlar", status: 400 } })
    db.deal.create.mockClear()

    await expect(leadManagementService.convertLead(auth, "lead-1", "pipe-1", "stage-1")).rejects.toThrow("faqat bitimlar")
    expect(ensureStageScope).toHaveBeenLastCalledWith(auth, "ws-1", "stage-1", "deals")
    expect(db.deal.create).not.toHaveBeenCalled()
  })

  it("bitimi bor liddan ikkinchi bitim ochilmaydi", async () => {
    db.lead.findFirst.mockResolvedValue({ id: "lead-1", status: "NEW", title: "Ali", contactId: "contact-1", ownerId: "user-1" })
    db.deal.findFirst.mockResolvedValueOnce({ id: "deal-0" })
    db.deal.create.mockClear()

    await expect(leadManagementService.convertLead(auth, "lead-1", "pipe-1", "stage-1")).rejects.toThrow(LEAD_HAS_DEAL_ERROR)
    expect(db.deal.create).not.toHaveBeenCalled()
  })
})
