import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  memberFindMany: vi.fn(),
  stageFindMany: vi.fn(),
  pipelineFindMany: vi.fn(),
  orgUnitFindMany: vi.fn(),
  ruleCount: vi.fn(),
  isWorkspaceModuleEnabled: vi.fn(),
}))

vi.mock("../server/db", () => ({
  prisma: {
    workspaceMember: { findMany: mocks.memberFindMany },
    stage: { findMany: mocks.stageFindMany },
    pipeline: { findMany: mocks.pipelineFindMany },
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
import { getAutomationCatalogForModules } from "../server/automations/catalog"

describe("automation rule validation", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.memberFindMany.mockResolvedValue([])
    mocks.stageFindMany.mockResolvedValue([])
    mocks.pipelineFindMany.mockResolvedValue([])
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

  it("rejects triggers without a runtime handler (S10)", async () => {
    await expect(
      assertAutomationRuleShape({ workspaceId: "ws-1", triggerType: "deal_value_changed", actions: [] })
    ).rejects.toThrow(/qo'llab-quvvatlanmaydi/)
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

    // Standart lid ustunlari va shablon tokenlari tekshirilmaydi
    await expect(
      assertAutomationReferencesBelongToWorkspace({
        workspaceId: "ws-1",
        triggerConfigJson: { stageId: "NEW" },
        actions: [{ configJson: { ownerId: "{{deal.ownerId}}" } }],
      })
    ).resolves.toBeUndefined()
    expect(mocks.stageFindMany).toHaveBeenCalledTimes(1)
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
