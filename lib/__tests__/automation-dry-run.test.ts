import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  getById: vi.fn(),
  smsAccount: vi.fn(),
  recipients: vi.fn(),
  emailAccount: vi.fn(),
  findSampleDeal: vi.fn(),
  hasConnectedChannel: vi.fn(),
  createAutomationDryRun: vi.fn(),
}))

vi.mock("@/lib/server/automations", async () => {
  const { actionConfigSchemas } = await import("@/lib/server/automations/schemas")
  return {
    validateActionConfig: (type: keyof typeof actionConfigSchemas, config: unknown) => actionConfigSchemas[type].safeParse(config),
  }
})
vi.mock("@/lib/server/automations/employee-alerts", () => ({
  getActiveHttpsmsAccount: mocks.smsAccount,
  resolveAutomationRecipients: mocks.recipients,
}))
vi.mock("@/lib/server/workspace-email", () => ({ getActiveWorkspaceEmailAccount: mocks.emailAccount }))
vi.mock("@/lib/server/services/automation-rule", () => ({ automationRuleService: { getById: mocks.getById } }))
vi.mock("@/lib/server/services/automation-test-run/automation-test-run.repository", () => ({
  findSampleDeal: mocks.findSampleDeal,
  hasConnectedChannel: mocks.hasConnectedChannel,
  createAutomationDryRun: mocks.createAutomationDryRun,
}))

import { automationTestRunService } from "@/lib/server/services/automation-test-run/automation-test-run.service"

async function dryRun(type: string, configJson: object) {
  mocks.getById.mockResolvedValue({
    id: "rule-1",
    kind: "rule",
    stageId: "stage-1",
    pipelineId: "pipe-1",
    actions: [{ id: "a-1", type, configJson, order: 0 }],
  })
  await automationTestRunService.createDryRun({ workspaceId: "ws-1", ruleId: "rule-1" })
  const [, steps, status] = mocks.createAutomationDryRun.mock.calls[0]
  return { status, step: { status: steps[0].status, error: steps[0].error } }
}

describe("automation dry run", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.findSampleDeal.mockResolvedValue({ id: "deal-1", title: "Bitim 5" })
    mocks.recipients.mockResolvedValue([{ userId: "user-1" }])
  })

  it("reports a missing connection instead of a success", async () => {
    expect(await dryRun("send_sms", { body: "Salom" })).toEqual({
      status: "skipped",
      step: { status: "skipped", error: "SMS provayder ulanmagan" },
    })
    mocks.createAutomationDryRun.mockClear()
    mocks.smsAccount.mockResolvedValue({ id: "sms-1" })
    expect(await dryRun("send_sms", { body: "Salom" })).toEqual({ status: "completed", step: { status: "completed", error: null } })
  })

  it("looks for the recipient in a sample deal, and does not guess when there is none", async () => {
    const config = { recipientType: "responsible_manager", title: "T", message: "M" }
    mocks.recipients.mockResolvedValue([])
    expect((await dryRun("send_notification", config)).step.error).toBe("Qabul qiluvchi topilmadi («Bitim 5» bitimi misolida)")

    mocks.createAutomationDryRun.mockClear()
    mocks.findSampleDeal.mockResolvedValue(null)
    expect((await dryRun("send_notification", config)).status).toBe("completed")
  })

  it("checks the single employee chosen in Settings", async () => {
    await dryRun("send_notification", { title: "T", message: "M", recipientId: "user-7" })
    expect(mocks.recipients).toHaveBeenCalledWith(
      "ws-1",
      expect.anything(),
      expect.objectContaining({ recipientType: "specific_users", recipientUserIds: ["user-7"] })
    )
  })
})
