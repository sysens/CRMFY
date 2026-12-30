import { beforeEach, describe, expect, it, vi } from "vitest"

import type { AuthContext } from "@/lib/server/auth"

const mocks = vi.hoisted(() => ({
  findRule: vi.fn(),
  updateRule: vi.fn(),
  ensurePipelineScope: vi.fn(),
  ensureStageScope: vi.fn(),
  ensureDefaultLeadStage: vi.fn(),
  scheduleRuleForWaitingDeals: vi.fn(),
}))

vi.mock("@/lib/server/automations/timers", () => ({
  scheduleRuleForWaitingDeals: mocks.scheduleRuleForWaitingDeals,
}))
vi.mock("@/lib/server/logger", () => ({ logger: { error: vi.fn() } }))

vi.mock("@/lib/server/services/automation-rule/automation-rule.repository", () => ({
  findAutomationRuleById: mocks.findRule,
  updateAutomationRule: mocks.updateRule,
}))
vi.mock("@/lib/server/services/automation-rule/automation-rule.validation", () => ({
  assertAutomationReferencesBelongToWorkspace: vi.fn(),
  assertAutomationRuleCapacity: vi.fn(),
  assertAutomationRuleShape: vi.fn(),
}))
vi.mock("@/lib/server/pipeline-scope", () => ({
  ensurePipelineScope: mocks.ensurePipelineScope,
  ensureStageScope: mocks.ensureStageScope,
}))
vi.mock("@/lib/server/lead-stages", () => ({
  ensureDefaultLeadStageForPipeline: mocks.ensureDefaultLeadStage,
  getLeadStageErrorMessage: (error: Error) => `xabar:${error.message}`,
  isDefaultLeadStageId: (id: string) => id === "NEW",
}))

import { AutomationRuleService } from "@/lib/server/services/automation-rule/automation-rule.service"

const auth = { user: { id: "user-1" } } as unknown as AuthContext

describe("AutomationRuleService.update doirasi", () => {
  const service = new AutomationRuleService()

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.scheduleRuleForWaitingDeals.mockResolvedValue(undefined)
    mocks.findRule.mockResolvedValue({ id: "r-1", pipelineId: "p-1", stageId: "s-1", triggerConfigJson: {}, actions: [] })
    mocks.updateRule.mockResolvedValue({ id: "r-1" })
    mocks.ensurePipelineScope.mockResolvedValue({ value: { id: "p-1" } })
    mocks.ensureStageScope.mockResolvedValue({ failure: { status: 404, error: "Bosqich topilmadi" } })
  })

  it("bosqichi o'chirilgan qoidani o'chirib qo'yish mumkin, yoqish esa mumkin emas", async () => {
    await service.update(auth, "ws-1", "r-1", { enabled: false })
    expect(mocks.updateRule).toHaveBeenCalledWith("ws-1", "r-1", { enabled: false })

    await expect(service.update(auth, "ws-1", "r-1", { enabled: true })).rejects.toThrow("Bosqich topilmadi")
    expect(mocks.updateRule).toHaveBeenCalledTimes(1)
  })

  it("boshqa bo'lim qoidasini o'chirib qo'yishga ham ruxsat bermaydi", async () => {
    mocks.ensureStageScope.mockResolvedValue({ failure: { status: 403, error: "Ruxsat yo'q" } })

    await expect(service.update(auth, "ws-1", "r-1", { enabled: false })).rejects.toThrow("Ruxsat yo'q")
    expect(mocks.updateRule).not.toHaveBeenCalled()
  })

  it("standart lid bosqichi xatosini tushunarli matnda qaytaradi", async () => {
    mocks.ensureDefaultLeadStage.mockRejectedValue(new Error("lead_stage_default_in_other_pipeline"))

    await expect(service.update(auth, "ws-1", "r-1", { stageId: "NEW" })).rejects.toThrow(
      "xabar:lead_stage_default_in_other_pipeline"
    )
  })

  it("vaqtli qoida yoqilganda yoki vaqti o'zgarganda kutayotgan bitimlarga taymer qo'yadi", async () => {
    const rule = {
      id: "r-1",
      pipelineId: null,
      stageId: null,
      enabled: true,
      triggerType: "time_based",
      triggerConfigJson: { stageId: "s-1", afterMinutes: 60 },
      actions: [],
    }
    const save = async (before: object, after: object) => {
      mocks.findRule.mockResolvedValue({ ...rule, ...before })
      mocks.updateRule.mockResolvedValue({ ...rule, ...after })
      return service.update(auth, "ws-1", "r-1", { name: "Eslatma" })
    }

    await save({}, {})
    await save({}, { enabled: false })
    expect(mocks.scheduleRuleForWaitingDeals).not.toHaveBeenCalled()

    await save({ enabled: false }, {})
    expect(mocks.scheduleRuleForWaitingDeals).toHaveBeenCalledTimes(1)

    mocks.scheduleRuleForWaitingDeals.mockRejectedValueOnce(new Error("redis"))
    await expect(save({ triggerConfigJson: { stageId: "s-1", afterMinutes: 30 } }, {})).resolves.toMatchObject({ id: "r-1" })
    expect(mocks.scheduleRuleForWaitingDeals).toHaveBeenCalledTimes(2)
  })
})
