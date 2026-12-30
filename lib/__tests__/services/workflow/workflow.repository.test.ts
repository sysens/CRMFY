import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  leadUpdate: vi.fn(async () => ({})),
  applicationFindFirst: vi.fn(async () => ({
    status: "ACCEPTED",
    submittedAt: new Date("2026-01-01T00:00:00.000Z"),
    acceptedAt: new Date("2026-02-01T00:00:00.000Z"),
    rejectedAt: null,
  })),
  applicationUpdate: vi.fn(async () => ({})),
  visaFindFirst: vi.fn(async () => ({ submittedAt: new Date("2026-01-01T00:00:00.000Z"), decisionDate: null })),
  visaUpdate: vi.fn(async () => ({})),
  stageFindFirst: vi.fn(),
  executionFindFirst: vi.fn(),
  dealFindFirst: vi.fn(),
  dealUpdate: vi.fn(async () => ({})),
  leadFindFirst: vi.fn(),
  deadlineFindFirst: vi.fn(),
  memberFindUnique: vi.fn(async () => ({ orgUnitId: "unit-2" })),
  assignLeadToUser: vi.fn(async () => ({ previousOwnerId: null })),
  createTask: vi.fn(async () => ({ id: "task-1" })),
  notifyTaskAssignment: vi.fn(async () => undefined),
  ensureLeadSource: vi.fn(async () => ({ id: "source-1", slug: "instagram" })),
  changeDealStatus: vi.fn(async () => undefined),
  createNotifications: vi.fn(async () => []),
  listWorkspaceAdminUserIds: vi.fn(async () => ["admin-1", "admin-2"]),
}))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    lead: { findFirst: mocks.leadFindFirst, update: mocks.leadUpdate },
    deal: { findFirst: mocks.dealFindFirst, update: mocks.dealUpdate },
    application: { findFirst: mocks.applicationFindFirst, update: mocks.applicationUpdate },
    applicationDeadline: { findFirst: mocks.deadlineFindFirst },
    visaApplication: { findFirst: mocks.visaFindFirst, update: mocks.visaUpdate },
    stage: { findFirst: mocks.stageFindFirst },
    workflowExecution: { findFirst: mocks.executionFindFirst },
    workspaceMember: { findUnique: mocks.memberFindUnique },
  },
}))
vi.mock("@/lib/server/lead-sources", () => ({ ensureLeadSource: mocks.ensureLeadSource }))
vi.mock("@/lib/server/services/lead-distribution.service", () => ({ assignLeadToUser: mocks.assignLeadToUser }))
vi.mock("@/lib/server/services/org-structure", () => ({
  orgStructureService: { getWorkspaceRootOrgUnitId: vi.fn(async () => "root") },
}))
vi.mock("@/lib/server/services/task/task.service", () => ({
  taskService: { create: mocks.createTask, notifyTaskAssignment: mocks.notifyTaskAssignment },
}))
vi.mock("@/lib/server/notifications", () => ({ createNotifications: mocks.createNotifications }))
vi.mock("@/lib/server/services/deal/deal.service", () => ({ invalidateDealCaches: vi.fn() }))
vi.mock("@/lib/server/services/deal/deal-transition", () => ({ changeDealStatus: mocks.changeDealStatus }))
vi.mock("@/lib/server/services/lead-sla-monitor.repository", () => ({
  listWorkspaceAdminUserIds: mocks.listWorkspaceAdminUserIds,
}))

import { getWorkflowFields } from "@/lib/shared/workflow-fields"
import {
  createDecisionNotifications,
  createTaskForEntity,
  findExecutionRecord,
  resolveEntitySnapshot,
  setEntityField,
  updateEntityOwner,
  updateEntityStatus,
} from "@/lib/server/services/workflow/workflow.repository"

function snapshot(type: string) {
  return {
    type,
    id: "entity-1",
    workspaceId: "ws-1",
    ownerId: null,
    branchId: null,
    departmentId: null,
    orgUnitId: null,
    values: { status: "old" },
  }
}

describe("updateEntityStatus", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.stageFindFirst.mockResolvedValue(null)
  })

  it.each([
    ["deal", "PREPARING"],
    ["deal", ""],
    ["lead", "SUBMITTED"],
    ["lead", "CONVERTED"],
    ["application", "won"],
    ["visa_application", "ACCEPTED"],
    ["deadline", "SUBMITTED"],
  ])("rejects a status that a %s cannot have (%s)", async (type, status) => {
    await expect(updateEntityStatus(snapshot(type), status)).rejects.toThrow("qo'yib bo'lmaydi")

    expect(mocks.changeDealStatus).not.toHaveBeenCalled()
    expect(mocks.leadUpdate).not.toHaveBeenCalled()
    expect(mocks.applicationUpdate).not.toHaveBeenCalled()
    expect(mocks.visaUpdate).not.toHaveBeenCalled()
  })

  it("writes statuses that belong to the record type", async () => {
    await updateEntityStatus(snapshot("deal"), "won")
    await updateEntityStatus(snapshot("lead"), "CONTACTED")
    await updateEntityStatus(snapshot("application"), "SUBMITTED")
    await updateEntityStatus(snapshot("visa_application"), "APPROVED")

    expect(mocks.changeDealStatus).toHaveBeenCalledWith("ws-1", "entity-1", "won")
    expect(mocks.leadUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "CONTACTED" }) })
    )
    expect(mocks.applicationUpdate).toHaveBeenCalledTimes(1)
    expect(mocks.visaUpdate).toHaveBeenCalledWith({
      where: { id: "entity-1" },
      data: { status: "APPROVED", decisionDate: expect.any(Date) },
    })
  })

  it("moves an application's dates together with its status", async () => {
    await updateEntityStatus(snapshot("application"), "PREPARING")

    expect(mocks.applicationUpdate).toHaveBeenCalledWith({
      where: { id: "entity-1" },
      data: {
        status: "PREPARING",
        statusChangedAt: expect.any(Date),
        submittedAt: null,
        acceptedAt: null,
        rejectedAt: null,
      },
    })
  })

  it("accepts a custom stage of a lead pipeline in this workspace", async () => {
    mocks.stageFindFirst.mockImplementation(async ({ where }: { where: { stageType?: string } }) =>
      where.stageType ? null : { id: "stage-1", pipelineId: "leads-1" }
    )

    await updateEntityStatus(snapshot("lead"), "stage-1")

    expect(mocks.stageFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: "stage-1", workspaceId: "ws-1", pipeline: { entityType: "leads" } }),
      })
    )
    expect(mocks.leadUpdate).toHaveBeenCalledTimes(1)
  })
})

describe("findExecutionRecord", () => {
  it("returns the payload of the event that started the execution", async () => {
    const row = { id: "exec-1", workflow: { name: "W" }, formRequests: [] }
    mocks.executionFindFirst
      .mockResolvedValueOnce({ ...row, triggeredBy: { eventName: "deal.created", payload: { automationDepth: 2 } } })
      .mockResolvedValueOnce({ ...row, triggeredBy: null })

    expect((await findExecutionRecord("ws-1", "exec-1"))?.triggerPayload).toEqual({ automationDepth: 2 })
    expect((await findExecutionRecord("ws-1", "exec-1"))?.triggerPayload).toEqual({})
  })

  it("returns the answers of every form submitted so far, the latest one winning", async () => {
    mocks.executionFindFirst.mockResolvedValueOnce({
      id: "exec-1",
      workflow: { name: "W" },
      triggeredBy: null,
      formRequests: [{ submissionJson: { budget: "100", city: "Toshkent" } }, { submissionJson: { budget: "200" } }],
    })

    expect((await findExecutionRecord("ws-1", "exec-1"))?.formSubmission).toEqual({ budget: "200", city: "Toshkent" })
  })
})

describe("resolveEntitySnapshot", () => {
  beforeEach(() => vi.clearAllMocks())

  const dealContext = {
    dealId: "deal-1",
    contactId: "contact-1",
    contact: { email: "client@example.com" },
    deal: { ownerId: "owner-1", branchId: null, orgUnitId: "unit-1", pipeline: { departmentId: null } },
  }
  const rows: Record<string, object> = {
    deal: {
      id: "deal-1", workspaceId: "ws-1", ownerId: "owner-1", branchId: null, orgUnitId: "unit-1",
      pipeline: { departmentId: null }, contact: { email: "client@example.com" },
      status: "open", title: "T", stageId: "s", pipelineId: "p", valueCents: 100, currency: "UZS", tags: [],
      priority: "medium", leadSource: "instagram",
    },
    lead: {
      id: "lead-1", workspaceId: "ws-1", ownerId: null, orgUnitId: "unit-1", leadSourceId: "source-1",
      leadSource: { slug: "instagram" }, status: "NEW", title: "T", firstName: null, lastName: null, name: "N",
      phone: null, email: null,
    },
    application: { id: "app-1", workspaceId: "ws-1", status: "PREPARING", visaStatus: "NOT_STARTED", ...dealContext },
    visa_application: {
      id: "visa-1", workspaceId: "ws-1", applicationId: "app-1", status: "PREPARING",
      application: { status: "ACCEPTED", ...dealContext },
    },
    deadline: {
      id: "deadline-1", workspaceId: "ws-1", applicationId: "app-1", title: "T", type: "DOCUMENTS",
      dueDate: new Date("2026-05-01T00:00:00.000Z"), isCompleted: false, application: dealContext,
    },
  }

  it.each([
    ["deal", "deal_created"],
    ["lead", "lead_created"],
    ["application", "application_status_changed"],
    ["visa_application", "visa_status_changed"],
    ["deadline", "deadline_approaching"],
  ])("loads every condition field offered for a %s and its own org unit", async (type, trigger) => {
    const finders: Record<string, { mockResolvedValueOnce: (row: never) => unknown }> = {
      deal: mocks.dealFindFirst,
      lead: mocks.leadFindFirst,
      application: mocks.applicationFindFirst,
      visa_application: mocks.visaFindFirst,
      deadline: mocks.deadlineFindFirst,
    }
    finders[type].mockResolvedValueOnce(rows[type] as never)

    const result = await resolveEntitySnapshot(type, "ws-1", "entity-1")

    expect(result?.orgUnitId).toBe("unit-1")
    expect(Object.keys(result?.values ?? {})).toEqual(
      expect.arrayContaining(Object.keys(getWorkflowFields("condition", trigger)))
    )
  })

  it("does not find a deleted deal or lead", async () => {
    await resolveEntitySnapshot("deal", "ws-1", "deal-1")
    await resolveEntitySnapshot("lead", "ws-1", "lead-1")

    for (const find of [mocks.dealFindFirst, mocks.leadFindFirst]) {
      expect(find).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ deletedAt: null }) }))
    }
  })
})

describe("updateEntityOwner", () => {
  beforeEach(() => vi.clearAllMocks())

  it("moves the linked deal of a visa to the new owner and his unit", async () => {
    mocks.dealFindFirst.mockResolvedValue({ ownerId: "owner-1" })
    const visa = { ...snapshot("visa_application"), dealId: "deal-1" }

    expect(await updateEntityOwner(visa, "owner-2")).toEqual({ dealId: "deal-1", previousOwnerId: "owner-1" })
    expect(mocks.dealUpdate).toHaveBeenCalledWith({
      where: { id: "deal-1", workspaceId: "ws-1" },
      data: { ownerId: "owner-2", orgUnitId: "unit-2" },
    })

    expect(await updateEntityOwner(visa, "owner-1")).toBeNull()
    expect(mocks.dealUpdate).toHaveBeenCalledTimes(1)
  })

  it("assigns a lead through the shared assignment and reports a record without a deal", async () => {
    await updateEntityOwner(snapshot("lead"), "owner-2")
    expect(mocks.assignLeadToUser).toHaveBeenCalledWith({ workspaceId: "ws-1", leadId: "entity-1", userId: "owner-2" })

    await expect(updateEntityOwner(snapshot("application"), "owner-2")).rejects.toThrow("bitim bog'lanmagan")
  })
})

describe("setEntityField", () => {
  it("stores the lead source of a deal as a reference and rejects fields it cannot write", async () => {
    await setEntityField(snapshot("deal"), "leadSource", "Instagram")
    expect(mocks.dealUpdate).toHaveBeenLastCalledWith({
      where: { id: "entity-1" },
      data: { leadSource: "instagram", leadSourceId: "source-1" },
    })

    await expect(setEntityField(snapshot("application"), "notes", "x")).rejects.toThrow("o'zgartirib bo'lmaydi")
  })
})

describe("createTaskForEntity", () => {
  it("links the task to the visa's deal and tells the assignee", async () => {
    const dueAt = new Date("2026-05-01T00:00:00.000Z")
    await createTaskForEntity(
      { ...snapshot("visa_application"), dealId: "deal-1", contactId: "contact-1" },
      { ownerId: "owner-1", type: "meet", title: "Hujjat", dueAt }
    )

    expect(mocks.createTask).toHaveBeenCalledWith(
      expect.objectContaining({ dealId: "deal-1", contactId: "contact-1", leadId: undefined, type: "meet", dueAt })
    )
    expect(mocks.notifyTaskAssignment).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      taskId: "task-1",
      title: "Hujjat",
      userIds: ["owner-1"],
    })
  })
})

describe("createDecisionNotifications", () => {
  beforeEach(() => vi.clearAllMocks())

  const input = { workspaceId: "ws-1", title: "Tasdiq", body: "Matn", dedupeKey: "exec-1:node-1" }

  it("notifies the target, or the admins when nobody is responsible", async () => {
    await createDecisionNotifications({ ...input, targetUserId: "user-1" })
    await createDecisionNotifications({ ...input, targetUserId: null })

    const recipients = mocks.createNotifications.mock.calls.map(([rows]: unknown[]) =>
      (rows as Array<{ userId: string; link: string }>).map((row) => [row.userId, row.link])
    )
    expect(recipients).toEqual([
      [["user-1", "/tasks"]],
      [["admin-1", "/tasks"], ["admin-2", "/tasks"]],
    ])
  })
})
