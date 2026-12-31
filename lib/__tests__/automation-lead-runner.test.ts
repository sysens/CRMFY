import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  leadFindFirst: vi.fn(),
  leadUpdateMany: vi.fn(),
  ruleFindMany: vi.fn(),
  stageFindMany: vi.fn(),
  memberFindUnique: vi.fn(),
  notificationCreateMany: vi.fn(),
  taskCreate: vi.fn(),
  bumpDashboardCacheVersion: vi.fn(),
  redisSet: vi.fn(),
  recordTimelineEvent: vi.fn(),
  recordAuditLog: vi.fn(),
  sendRealtimeNotification: vi.fn(),
  assignLeadToUser: vi.fn(),
  distributeUnassignedLead: vi.fn(),
  resolveAutomationRecipients: vi.fn(),
  enqueueWebhookDelivery: vi.fn(),
  sendAutomationSms: vi.fn(),
}))

vi.mock("../server/db", () => ({
  prisma: {
    lead: { findFirst: mocks.leadFindFirst, updateMany: mocks.leadUpdateMany },
    automationRule: { findMany: mocks.ruleFindMany },
    pipeline: { findMany: vi.fn(async () => [{ id: "leads-pipe" }]) },
    stage: { findMany: mocks.stageFindMany },
    workspace: { findUnique: vi.fn(async () => ({ inboxRoutingMode: "per_user" })) },
    workspaceMember: { findUnique: mocks.memberFindUnique },
    notification: { createManyAndReturn: mocks.notificationCreateMany },
    task: { create: mocks.taskCreate },
  },
}))
vi.mock("../server/cache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../server/cache")>()),
  bumpDashboardCacheVersion: mocks.bumpDashboardCacheVersion,
}))
vi.mock("../server/redis", () => ({ redis: { set: mocks.redisSet } }))
vi.mock("../server/logger", () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() } }))
vi.mock("../server/events", () => ({ recordTimelineEvent: mocks.recordTimelineEvent }))
vi.mock("../server/audit-logger", () => ({ recordAuditLog: mocks.recordAuditLog }))
vi.mock("../server/pusher", () => ({ sendRealtimeNotification: mocks.sendRealtimeNotification }))
vi.mock("../server/webhooks", () => ({ enqueueWebhookDelivery: mocks.enqueueWebhookDelivery }))
vi.mock("../server/services/lead-distribution.service", () => ({
  assignLeadToUser: mocks.assignLeadToUser,
  distributeUnassignedLead: mocks.distributeUnassignedLead,
}))
vi.mock("../server/automations/employee-alerts", () => ({
  resolveAutomationRecipients: mocks.resolveAutomationRecipients,
}))
vi.mock("../server/automations/sms", () => ({
  sendAutomationSms: mocks.sendAutomationSms,
  maskPhone: (value: string | null) => value,
}))

import {
  runLeadCreatedEntityAutomations,
  runLeadStatusChangedAutomations,
} from "../server/automations/lead-runner"

const lead = {
  id: "lead-1",
  workspaceId: "ws-1",
  ownerId: "user-1",
  contactId: null,
  status: "CONTACTED",
  name: "Ali Valiyev",
  firstName: null,
  lastName: null,
  phone: "+998901112233",
  email: null,
  contact: null,
  owner: { name: "Operator" },
}

function statusEvent(payload: Record<string, unknown> = {}) {
  return {
    name: "lead.status_changed",
    workspaceId: "ws-1",
    entityType: "lead" as const,
    entityId: "lead-1",
    payload: { leadId: "lead-1", fromStatus: "NEW", toStatus: "CONTACTED", actorUserId: "user-9", ...payload },
  }
}

describe("lead automation runner (S10)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.redisSet.mockResolvedValue("OK")
    mocks.leadFindFirst.mockResolvedValue(lead)
    mocks.stageFindMany.mockResolvedValue([
      { id: "col-new", name: "Yangi lid", color: "#111", order: 1, stageType: "normal" },
      { id: "col-contacted", name: "Aloqa qilindi", color: "#222", order: 2, stageType: "normal" },
    ])
    mocks.memberFindUnique.mockResolvedValue({ userId: "user-1" })
    mocks.distributeUnassignedLead.mockResolvedValue({ status: "assigned", assignedUserId: "user-2" })
    mocks.assignLeadToUser.mockResolvedValue({ previousOwnerId: "user-1" })
    mocks.resolveAutomationRecipients.mockResolvedValue([{ userId: "user-1" }])
    mocks.notificationCreateMany.mockImplementation(async ({ data }: { data: object[] }) =>
      data.map((row, index) => ({ link: null, ...row, id: `n-${index}`, createdAt: new Date() }))
    )
  })

  it("tells the next robot about the owner whom the previous one has just assigned", async () => {
    const robot = (id: string, type: string, configJson: object) => ({
      id,
      workspaceId: "ws-1",
      kind: "rule",
      stageId: "__lead_stage__:ws-1:CONTACTED",
      triggerType: "stage_entry",
      triggerConfigJson: { stageId: "__lead_stage__:ws-1:CONTACTED" },
      actions: [{ id: `${id}-a`, type, configJson, order: 0 }],
    })
    mocks.ruleFindMany.mockResolvedValue([
      robot("rule-1", "assign_round_robin_online", {}),
      robot("rule-2", "send_notification", { title: "Lid", message: "Yangi lid" }),
    ])
    let ownerId: string | null = null
    mocks.leadFindFirst.mockImplementation(async () => ({ ...lead, ownerId }))
    mocks.distributeUnassignedLead.mockImplementation(async () => {
      ownerId = "user-2"
      return { status: "assigned", assignedUserId: "user-2" }
    })

    await runLeadStatusChangedAutomations({ workspaceId: "ws-1", leadId: "lead-1", event: statusEvent() })

    expect(mocks.resolveAutomationRecipients).toHaveBeenCalledWith(
      "ws-1",
      expect.objectContaining({ ownerId: "user-2" }),
      expect.anything()
    )
    // Biriktirish roboti ro'yxatda birinchi bo'lsa, birinchi ishlashi ham kerak
    expect(mocks.ruleFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] })
    )
  })

  it("runs stage_entry robots placed on a lead column when the lead status changes", async () => {
    mocks.ruleFindMany.mockResolvedValue([
      {
        id: "rule-1",
        workspaceId: "ws-1",
        kind: "rule",
        stageId: "__lead_stage__:ws-1:CONTACTED",
        triggerType: "stage_entry",
        triggerConfigJson: { stageId: "__lead_stage__:ws-1:CONTACTED" },
        actions: [
          { id: "a1", type: "send_notification", configJson: { title: "Lid", message: "{{lead.name}} bog'landi" }, order: 0 },
          { id: "a2", type: "add_tag", configJson: { tag: "x" }, order: 1 },
        ],
      },
    ])

    await runLeadStatusChangedAutomations({ workspaceId: "ws-1", leadId: "lead-1", event: statusEvent() })

    expect(mocks.notificationCreateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [expect.objectContaining({ userId: "user-1", body: "Ali Valiyev bog'landi", link: "/leads?id=lead-1" })],
      })
    )
    expect(mocks.sendRealtimeNotification).toHaveBeenCalledWith(
      "ws-1",
      "notification",
      expect.objectContaining({ id: "n-0" }),
      { userId: "user-1" }
    )
    // add_tag lid uchun qo'llab-quvvatlanmaydi — audit bilan o'tkazib yuboriladi
    expect(mocks.recordAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({ actionType: "add_tag", status: "skipped", error: "unsupported_for_lead" }),
      })
    )
  })

  it("writes the stage name of the lead into the text, not the status code", async () => {
    mocks.ruleFindMany.mockResolvedValue([
      {
        id: "rule-1",
        workspaceId: "ws-1",
        kind: "rule",
        pipelineId: "leads-pipe",
        stageId: "col-contacted",
        triggerType: "stage_entry",
        triggerConfigJson: { stageId: "col-contacted" },
        actions: [{ id: "a1", type: "send_notification", configJson: { title: "t", message: "Holat: {{lead.status}}" }, order: 0 }],
      },
    ])

    await runLeadStatusChangedAutomations({ workspaceId: "ws-1", leadId: "lead-1", event: statusEvent() })

    expect(mocks.notificationCreateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: [expect.objectContaining({ body: "Holat: Aloqa qilindi" })] })
    )
  })

  it("matches a real pipeline column when the lead still has a semantic status", async () => {
    mocks.ruleFindMany.mockResolvedValue(
      ["col-new", "col-contacted"].map((stageId) => ({
        id: `rule-${stageId}`,
        workspaceId: "ws-1",
        kind: "rule",
        pipelineId: "leads-pipe",
        stageId,
        triggerType: "stage_entry",
        triggerConfigJson: { stageId },
        actions: [{ id: "a1", type: "send_notification", configJson: { title: "t", message: stageId }, order: 0 }],
      }))
    )

    await runLeadStatusChangedAutomations({ workspaceId: "ws-1", leadId: "lead-1", event: statusEvent() })

    expect(mocks.notificationCreateMany).toHaveBeenCalledTimes(1)
    expect(mocks.notificationCreateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: [expect.objectContaining({ body: "col-contacted" })] })
    )
  })

  it("does not repeat a column robot when only the status id changes inside the same column", async () => {
    mocks.leadFindFirst.mockResolvedValue({ ...lead, status: "col-new" })
    mocks.ruleFindMany.mockResolvedValue([
      {
        id: "rule-new",
        workspaceId: "ws-1",
        kind: "rule",
        pipelineId: "leads-pipe",
        stageId: "col-new",
        triggerType: "stage_entry",
        triggerConfigJson: { stageId: "col-new" },
        actions: [{ id: "a1", type: "send_notification", configJson: { title: "t", message: "m" }, order: 0 }],
      },
    ])
    const run = (fromStatus: string) =>
      runLeadStatusChangedAutomations({
        workspaceId: "ws-1",
        leadId: "lead-1",
        event: statusEvent({ fromStatus, toStatus: "col-new" }),
      })

    await run("NEW")
    expect(mocks.notificationCreateMany).not.toHaveBeenCalled()

    await run("col-contacted")
    expect(mocks.notificationCreateMany).toHaveBeenCalledTimes(1)
  })

  it("matches lead_status_changed rules by from/to status", async () => {
    mocks.ruleFindMany.mockResolvedValue([
      {
        id: "rule-2",
        workspaceId: "ws-1",
        kind: "rule",
        stageId: null,
        triggerType: "lead_status_changed",
        triggerConfigJson: { fromStatus: "JUNK", toStatus: "CONTACTED" },
        actions: [{ id: "a1", type: "assign_round_robin_online", configJson: {}, order: 0 }],
      },
      {
        id: "rule-3",
        workspaceId: "ws-1",
        kind: "rule",
        stageId: null,
        triggerType: "lead_status_changed",
        triggerConfigJson: { toStatus: "CONTACTED" },
        actions: [{ id: "a1", type: "assign_round_robin_online", configJson: {}, order: 0 }],
      },
    ])

    await runLeadStatusChangedAutomations({ workspaceId: "ws-1", leadId: "lead-1", event: statusEvent() })

    expect(mocks.distributeUnassignedLead).toHaveBeenCalledTimes(1)
  })

  it("passes the round-robin settings on and audits a lead that nobody got as skipped", async () => {
    const config = { roleName: "Sotuvchi", orgUnitId: "unit-1", requireOnline: false }
    mocks.distributeUnassignedLead.mockResolvedValue({ status: "no_online_members" })
    mocks.ruleFindMany.mockResolvedValue([
      {
        id: "rule-rr",
        workspaceId: "ws-1",
        kind: "rule",
        stageId: null,
        triggerType: "lead_status_changed",
        triggerConfigJson: { toStatus: "CONTACTED" },
        actions: [
          { id: "a1", type: "assign_round_robin_online", configJson: config, order: 0 },
          { id: "a2", type: "assign_user", configJson: { userId: "user-2" }, order: 1 },
        ],
      },
    ])

    await runLeadStatusChangedAutomations({ workspaceId: "ws-1", leadId: "lead-1", event: statusEvent() })

    expect(mocks.distributeUnassignedLead).toHaveBeenCalledWith({ workspaceId: "ws-1", leadId: "lead-1", robot: config })
    expect(mocks.assignLeadToUser).toHaveBeenCalledWith({ workspaceId: "ws-1", leadId: "lead-1", userId: "user-2" })
    expect(mocks.recordAuditLog.mock.calls.map(([entry]) => [entry.payload.status, entry.payload.error])).toEqual([
      ["skipped", "no_online_members"],
      ["success", undefined],
    ])
  })

  it.each([
    ["UNASSIGNED", 1],
    ["CONTACTED", 0],
  ])("assigning the current owner again moves the lead only out of the hidden column (%s)", async (status, calls) => {
    mocks.leadFindFirst.mockResolvedValue({ ...lead, status })
    mocks.ruleFindMany.mockResolvedValue([
      {
        id: "rule-assign",
        workspaceId: "ws-1",
        kind: "rule",
        stageId: null,
        triggerType: "lead_status_changed",
        triggerConfigJson: { toStatus: status },
        actions: [{ id: "a1", type: "assign_user", configJson: { userId: "user-1" }, order: 0 }],
      },
    ])

    await runLeadStatusChangedAutomations({
      workspaceId: "ws-1",
      leadId: "lead-1",
      event: statusEvent({ toStatus: status }),
    })

    expect(mocks.assignLeadToUser).toHaveBeenCalledTimes(calls)
    expect(mocks.recordAuditLog.mock.calls.map(([entry]) => entry.payload.status)).toEqual(["success"])
  })

  it("ignores stale status events", async () => {
    mocks.leadFindFirst.mockResolvedValue({ ...lead, status: "JUNK" })
    mocks.ruleFindMany.mockResolvedValue([])

    await runLeadStatusChangedAutomations({ workspaceId: "ws-1", leadId: "lead-1", event: statusEvent() })

    expect(mocks.ruleFindMany).not.toHaveBeenCalled()
  })

  it("keeps legacy round-robin-only behaviour for unscoped lead_created rules", async () => {
    mocks.leadFindFirst.mockResolvedValue({ ...lead, status: "UNASSIGNED" })
    mocks.ruleFindMany.mockResolvedValue([
      {
        id: "rule-rr",
        workspaceId: "ws-1",
        kind: "rule",
        stageId: "deal-stage-1",
        triggerType: "lead_created",
        triggerConfigJson: {},
        actions: [
          { id: "a1", type: "assign_round_robin_online", configJson: {}, order: 0 },
          { id: "a2", type: "send_notification", configJson: { title: "t", message: "m" }, order: 1 },
        ],
      },
    ])

    await runLeadCreatedEntityAutomations({
      workspaceId: "ws-1",
      leadId: "lead-1",
      event: { name: "lead.created", workspaceId: "ws-1", entityType: "lead", entityId: "lead-1", payload: {} },
    })

    expect(mocks.distributeUnassignedLead).toHaveBeenCalledTimes(1)
    expect(mocks.notificationCreateMany).not.toHaveBeenCalled()
  })

  it("runs first-column and any-pipeline robots when a lead is created", async () => {
    mocks.leadFindFirst.mockResolvedValue({ ...lead, status: "NEW" })
    const rule = (id: string, overrides: Record<string, unknown>) => ({
      id,
      workspaceId: "ws-1",
      kind: "rule",
      pipelineId: null,
      stageId: null,
      triggerType: "lead_created",
      triggerConfigJson: {},
      actions: [{ id: "a1", type: "send_notification", configJson: { title: "t", message: id }, order: 0 }],
      ...overrides,
    })
    mocks.ruleFindMany.mockResolvedValue([
      rule("entry-new", { triggerType: "stage_entry", triggerConfigJson: { stageId: "col-new" } }),
      rule("entry-contacted", { triggerType: "stage_entry", triggerConfigJson: { stageId: "col-contacted" } }),
      rule("any-pipeline", {}),
      rule("leads-pipeline", { triggerConfigJson: { pipelineId: "leads-pipe" } }),
      rule("deals-pipeline", { triggerConfigJson: { pipelineId: "deals-pipe" } }),
    ])
    const event = { name: "lead.created", workspaceId: "ws-1", entityType: "lead" as const, entityId: "lead-1" }
    const ran = () => mocks.notificationCreateMany.mock.calls.map(([args]) => args.data[0].body)

    await runLeadCreatedEntityAutomations({
      workspaceId: "ws-1",
      leadId: "lead-1",
      event: { ...event, payload: { status: "NEW" } },
    })
    expect(ran()).toEqual(["entry-new", "any-pipeline", "leads-pipeline"])

    // Lid navbat kutganda tarqatilgan: ustun robotini lead.status_changed ishga tushiradi, ikki marta emas
    mocks.notificationCreateMany.mockClear()
    await runLeadCreatedEntityAutomations({
      workspaceId: "ws-1",
      leadId: "lead-1",
      event: { ...event, payload: { status: "UNASSIGNED" } },
    })
    expect(ran()).toEqual(["any-pipeline", "leads-pipeline"])
  })

  it("leaves delayed and conditional parts of an any-pipeline rule to the deal", async () => {
    const sms = { id: "a3", type: "send_sms", configJson: { body: "Eslatma" }, order: 2 }
    const rule = {
      workspaceId: "ws-1",
      kind: "rule",
      pipelineId: null,
      stageId: null,
      triggerType: "lead_created",
      triggerConfigJson: {},
    }
    mocks.ruleFindMany.mockResolvedValue([
      {
        ...rule,
        id: "rule-delay",
        actions: [
          { id: "a1", type: "send_notification", configJson: { title: "t", message: "darhol" }, order: 0 },
          { id: "a2", type: "wait_delay", configJson: { delayMinutes: 60 }, order: 1 },
          sms,
        ],
      },
      { ...rule, id: "rule-condition", conditionJson: { all: [{ field: "ownerId", operator: "exists" }] }, actions: [sms] },
    ])

    await runLeadCreatedEntityAutomations({
      workspaceId: "ws-1",
      leadId: "lead-1",
      event: { name: "lead.created", workspaceId: "ws-1", entityType: "lead", entityId: "lead-1", payload: {} },
    })

    expect(mocks.notificationCreateMany).toHaveBeenCalledTimes(1)
    expect(mocks.sendAutomationSms).not.toHaveBeenCalled()
  })

  it("does not assign tasks to users outside the workspace", async () => {
    mocks.memberFindUnique.mockImplementation(async (args: { where: { workspaceId_userId: { userId: string } } }) =>
      args.where.workspaceId_userId.userId === "user-1" ? { userId: "user-1" } : null
    )
    mocks.taskCreate.mockResolvedValue({ id: "t1", type: "call", dueAt: new Date(), ownerId: "user-1" })
    mocks.ruleFindMany.mockResolvedValue([
      {
        id: "rule-t",
        workspaceId: "ws-1",
        kind: "rule",
        stageId: null,
        triggerType: "lead_status_changed",
        triggerConfigJson: { toStatus: "CONTACTED" },
        actions: [{ id: "a1", type: "create_task", configJson: { type: "call", ownerId: "foreign" }, order: 0 }],
      },
    ])

    await runLeadStatusChangedAutomations({ workspaceId: "ws-1", leadId: "lead-1", event: statusEvent() })

    expect(mocks.taskCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ ownerId: "user-1", leadId: "lead-1" }) })
    )
    expect(mocks.bumpDashboardCacheVersion).toHaveBeenCalledWith("ws-1")
  })
})
