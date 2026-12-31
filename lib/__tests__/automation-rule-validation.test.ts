import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  memberFindMany: vi.fn(),
  stageFindMany: vi.fn(),
  pipelineFindMany: vi.fn(),
  pipelineFindFirst: vi.fn(),
  orgUnitFindMany: vi.fn(),
  ruleCount: vi.fn(),
  isWorkspaceModuleEnabled: vi.fn(),
}))

vi.mock("../server/db", () => ({
  prisma: {
    workspaceMember: { findMany: mocks.memberFindMany },
    stage: { findMany: mocks.stageFindMany },
    pipeline: { findMany: mocks.pipelineFindMany, findFirst: mocks.pipelineFindFirst },
    orgUnit: { findMany: mocks.orgUnitFindMany },
    automationRule: { count: mocks.ruleCount },
  },
}))
vi.mock("../server/workspace-settings", () => ({ isWorkspaceModuleEnabled: mocks.isWorkspaceModuleEnabled }))
vi.mock("../server/automations/lead-runner", () => ({
  LEAD_SUPPORTED_ACTION_TYPES: new Set(["send_notification", "create_task", "assign_round_robin_online"]),
}))

import {
  assertAutomationReferencesBelongToWorkspace,
  assertAutomationRuleCapacity,
  assertAutomationRuleShape,
  MAX_ACTIONS_PER_AUTOMATION_RULE,
  MAX_AUTOMATION_RULES_PER_WORKSPACE,
} from "../server/services/automation-rule/automation-rule.validation"
import { createAutomationRulePayloadSchema } from "../server/services/automation-rule/automation-rule.schemas"
import { getAutomationCatalogForModules } from "../server/automations/catalog"
import { changeFieldActionSchema, sendWebhookActionSchema } from "../server/automations/schemas"

describe("automation rule validation", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.memberFindMany.mockResolvedValue([])
    mocks.stageFindMany.mockResolvedValue([])
    mocks.pipelineFindMany.mockResolvedValue([])
    mocks.pipelineFindFirst.mockResolvedValue(null)
    mocks.orgUnitFindMany.mockResolvedValue([])
    mocks.isWorkspaceModuleEnabled.mockResolvedValue(true)
  })

  it("caps rules per workspace and actions per rule (S29)", async () => {
    mocks.ruleCount.mockResolvedValue(MAX_AUTOMATION_RULES_PER_WORKSPACE)
    await expect(assertAutomationRuleCapacity("ws-1")).rejects.toThrow(/500/)

    mocks.ruleCount.mockResolvedValue(3)
    await expect(assertAutomationRuleCapacity("ws-1")).resolves.toBeUndefined()

    await expect(
      assertAutomationRuleShape({
        workspaceId: "ws-1",
        triggerType: "stage_entry",
        triggerConfigJson: { stageId: "stage-1" },
        actions: Array.from({ length: MAX_ACTIONS_PER_AUTOMATION_RULE + 1 }, () => ({ type: "add_tag" })),
      })
    ).rejects.toThrow(/50/)
  })

  it("requires an action for a robot but not for a stage trigger", async () => {
    const input = { workspaceId: "ws-1", triggerType: "stage_entry" as const, triggerConfigJson: { stageId: "stage-1" }, actions: [] }

    await expect(assertAutomationRuleShape({ ...input, kind: "rule" })).rejects.toThrow(/kamida bitta amal/)
    await expect(assertAutomationRuleShape({ ...input, kind: "trigger" })).resolves.toBeUndefined()
  })

  it.each([
    "deal_value_changed",
    "document_sender_signed",
    "order_delivery_delivered",
    "crm_form_submitted",
    "customer_meeting_recorded",
    "returning_customer",
    "invoice_payment_paid",
    "order_payment_paid",
    "payment_link_paid",
  ])("rejects %s, a trigger without a runtime handler (S10)", async (triggerType) => {
    const input = { workspaceId: "ws-1", kind: "trigger", triggerType, actions: [] }

    await expect(assertAutomationRuleShape(input)).rejects.toThrow(/qo'llab-quvvatlanmaydi/)
    await expect(
      assertAutomationRuleShape({ ...input, existing: { triggerType: "stage_entry", triggerConfigJson: {} } })
    ).rejects.toThrow(/qo'llab-quvvatlanmaydi/)
    // Saqlangan eski qoida nomini yoki sozlamasini o'zgartirish mumkin
    await expect(
      assertAutomationRuleShape({ ...input, existing: { triggerType, triggerConfigJson: {} } })
    ).resolves.toBeUndefined()
  })

  it("accepts only known message channels, except the one an old rule already has", async () => {
    const check = (channel: string, existingChannel?: string) =>
      assertAutomationRuleShape({
        workspaceId: "ws-1",
        triggerType: "message_received",
        triggerConfigJson: { channel },
        actions: [{ type: "add_tag" }],
        ...(existingChannel
          ? { existing: { triggerType: "message_received", triggerConfigJson: { channel: existingChannel } } }
          : {}),
      })

    await expect(check("Telegram")).resolves.toBeUndefined()
    await expect(check("telegramm")).rejects.toThrow(/Bunday kanal yo'q: telegramm/)
    await expect(check("telegramm", "telegramm")).resolves.toBeUndefined()
    await expect(check("telegramm", "telegram")).rejects.toThrow(/Bunday kanal/)
  })

  it("saves an SMS robot only with a phone number, a token or the customer's own phone", () => {
    const save = (phone?: string) =>
      createAutomationRulePayloadSchema.safeParse({
        triggerType: "stage_entry",
        triggerConfigJson: { stageId: "stage-1" },
        actions: [{ type: "send_sms", configJson: { body: "Salom", ...(phone === undefined ? {} : { phone }) } }],
      })

    for (const phone of [undefined, "", "+998 90 123-45-67", "901234567", "{{contact.phone}}"]) {
      expect(save(phone).success, String(phone)).toBe(true)
    }
    expect(save("abc").error?.issues.map((issue) => issue.path.join("."))).toEqual(["actions.0.configJson.phone"])
  })

  it("only allows lead-safe actions on lead robots (S10)", async () => {
    await expect(
      assertAutomationRuleShape({
        workspaceId: "ws-1",
        triggerType: "lead_status_changed",
        triggerConfigJson: { toStatus: "NEW" },
        actions: [{ type: "send_notification" }, { type: "copy_deal" }],
      })
    ).rejects.toThrow(/copy_deal/)

    await expect(
      assertAutomationRuleShape({
        workspaceId: "ws-1",
        triggerType: "stage_entry",
        triggerConfigJson: { stageId: "NEW" },
        actions: [{ type: "add_tag" }],
      })
    ).rejects.toThrow(/add_tag/)

    // Oddiy (bitim) bosqichi — cheklov yo'q
    await expect(
      assertAutomationRuleShape({
        workspaceId: "ws-1",
        triggerType: "stage_entry",
        triggerConfigJson: { stageId: "cm123stage" },
        actions: [{ type: "add_tag" }],
      })
    ).resolves.toBeUndefined()
  })

  it("applies the lead limits to every stage of a leads pipeline, not only to the default ones", async () => {
    mocks.pipelineFindFirst.mockResolvedValue({ id: "lead-pipe" })
    const rule = { workspaceId: "ws-1", kind: "rule", triggerType: "stage_entry", triggerConfigJson: { stageId: "cm123lead" } }

    await expect(assertAutomationRuleShape({ ...rule, actions: [{ type: "add_tag" }] })).rejects.toThrow(/add_tag/)
    await expect(assertAutomationRuleShape({ ...rule, actions: [{ type: "create_task" }] })).resolves.toBeUndefined()
    expect(mocks.pipelineFindFirst).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ workspaceId: "ws-1", entityType: "leads" }) })
    )

    for (const wrong of [{ kind: "trigger" }, { triggerType: "time_based" }]) {
      await expect(assertAutomationRuleShape({ ...rule, ...wrong, actions: [{ type: "create_task" }] })).rejects.toThrow(
        /Lid voronkasida bu trigger ishlamaydi/
      )
    }
  })

  it("refuses education-only actions when the education module is disabled (U3)", async () => {
    mocks.isWorkspaceModuleEnabled.mockResolvedValue(false)
    await expect(
      assertAutomationRuleShape({
        workspaceId: "ws-1",
        triggerType: "time_based",
        triggerConfigJson: { stageId: "s1", afterMinutes: 10 },
        actions: [{ type: "validate_application_documents" }],
      })
    ).rejects.toThrow(/Ta'lim/)
  })

  it("accepts only known deal statuses and non-empty values in change_field", () => {
    const valid = (field: string, value: string | number) => changeFieldActionSchema.safeParse({ field, value }).success
    expect([valid("status", "won"), valid("valueCents", 0), valid("leadSource", "Instagram")]).toEqual([true, true, true])
    expect([valid("status", "qwerty"), valid("status", "toString"), valid("ownerId", " ")]).toEqual([false, false, false])
  })

  it("rejects ids that do not belong to the workspace (S25)", async () => {
    mocks.memberFindMany.mockResolvedValue([{ userId: "user-1" }])
    await expect(
      assertAutomationReferencesBelongToWorkspace({
        workspaceId: "ws-1",
        actions: [{ configJson: { ownerId: "user-1" } }, { configJson: { recipientUserIds: ["user-1", "user-x"] } }],
      })
    ).rejects.toThrow(/user-x/)

    mocks.stageFindMany.mockResolvedValue([])
    await expect(
      assertAutomationReferencesBelongToWorkspace({
        workspaceId: "ws-1",
        actions: [{ configJson: { targetStageId: "foreign-stage" } }],
      })
    ).rejects.toThrow(/foreign-stage/)
    await expect(
      assertAutomationReferencesBelongToWorkspace({
        workspaceId: "ws-1",
        actions: [{ configJson: { field: "stageId", value: "field-stage" } }],
      })
    ).rejects.toThrow(/field-stage/)

    // Standart lid ustunlari va shablon tokenlari tekshirilmaydi
    await expect(
      assertAutomationReferencesBelongToWorkspace({
        workspaceId: "ws-1",
        triggerConfigJson: { stageId: "NEW" },
        actions: [{ configJson: { ownerId: "{{deal.ownerId}}" } }],
      })
    ).resolves.toBeUndefined()
    expect(mocks.stageFindMany).toHaveBeenCalledTimes(2)
  })
})

describe("automation catalog module gating (U3)", () => {
  it("hides education playbook items and education options when the module is off", () => {
    const off = getAutomationCatalogForModules([])
    expect(off.items.some((item) => item.module === "education")).toBe(false)
    expect(off.items.some((item) => item.actionType === "validate_application_documents")).toBe(false)
    const copyDeal = off.items.find((item) => item.id === "copy_deal")
    expect(copyDeal?.defaultActionConfig?.copyEducationFields).toBe(false)

    const on = getAutomationCatalogForModules(["education"])
    expect(on.items.some((item) => item.id === "contract_validate_and_move_to_documents")).toBe(true)
    expect(on.items.find((item) => item.id === "copy_deal")?.defaultActionConfig?.copyEducationFields).toBe(true)
  })
})

it("refuses at save time every webhook address that delivery would refuse", () => {
  for (const url of ["http://hooks.example.com/crm", "https://user:pass@hooks.example.com/", "https://crm.internal/", "https://[::1]/"]) {
    expect(sendWebhookActionSchema.safeParse({ url }).success, url).toBe(false)
  }
  expect(sendWebhookActionSchema.safeParse({ url: "https://hooks.example.com/crm" }).success).toBe(true)
})
