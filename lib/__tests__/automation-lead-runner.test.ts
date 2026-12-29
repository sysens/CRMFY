import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  leadFindFirst: vi.fn(),
  leadUpdateMany: vi.fn(),
  ruleFindMany: vi.fn(),
  memberFindUnique: vi.fn(),
  notificationCreateMany: vi.fn(),
  taskCreate: vi.fn(),
  redisSet: vi.fn(),
  recordTimelineEvent: vi.fn(),
  recordAuditLog: vi.fn(),
  broadcastToUsers: vi.fn(),
  distributeUnassignedLead: vi.fn(),
  resolveAutomationRecipients: vi.fn(),
  enqueueWebhookDelivery: vi.fn(),
}))

vi.mock("../server/db", () => ({
  prisma: {
    lead: { findFirst: mocks.leadFindFirst, updateMany: mocks.leadUpdateMany },
    automationRule: { findMany: mocks.ruleFindMany },
    workspaceMember: { findUnique: mocks.memberFindUnique },
    notification: { createMany: mocks.notificationCreateMany },
    task: { create: mocks.taskCreate },
  },
}))
vi.mock("../server/redis", () => ({ redis: { set: mocks.redisSet } }))
vi.mock("../server/logger", () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() } }))
vi.mock("../server/events", () => ({ recordTimelineEvent: mocks.recordTimelineEvent }))
vi.mock("../server/audit-logger", () => ({ recordAuditLog: mocks.recordAuditLog }))
vi.mock("../server/pusher", () => ({ broadcastToUsers: mocks.broadcastToUsers }))
vi.mock("../server/webhooks", () => ({ enqueueWebhookDelivery: mocks.enqueueWebhookDelivery }))
vi.mock("../server/services/lead-distribution.service", () => ({
  distributeUnassignedLead: mocks.distributeUnassignedLead,
}))
vi.mock("../server/automations/employee-alerts", () => ({
  resolveAutomationRecipients: mocks.resolveAutomationRecipients,
}))
vi.mock("../server/automations/sms", () => ({
  sendAutomationSms: vi.fn(),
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
    mocks.memberFindUnique.mockResolvedValue({ userId: "user-1" })
    mocks.resolveAutomationRecipients.mockResolvedValue([{ userId: "user-1" }])
    mocks.broadcastToUsers.mockResolvedValue(undefined)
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
    expect(mocks.broadcastToUsers).toHaveBeenCalledWith(["user-1"], "notification", expect.any(Object))
    // add_tag lid uchun qo'llab-quvvatlanmaydi — audit bilan o'tkazib yuboriladi
    expect(mocks.recordAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({ actionType: "add_tag", status: "skipped", error: "unsupported_for_lead" }),
      })
    )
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
  })
})
