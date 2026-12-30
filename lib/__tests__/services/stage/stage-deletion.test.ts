import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  findStageById: vi.fn(),
  findStagesByPipeline: vi.fn(),
  deleteStageIfEmpty: vi.fn(),
  deleteLeadStage: vi.fn(),
}))

vi.mock("@/lib/server/services/stage/stage.repository", () => ({
  findStageById: mocks.findStageById,
  findStagesByPipeline: mocks.findStagesByPipeline,
  deleteStageIfEmpty: mocks.deleteStageIfEmpty,
}))
vi.mock("@/lib/server/lead-stages", () => ({
  deleteLeadStage: mocks.deleteLeadStage,
  getLeadStageErrorMessage: vi.fn((error: Error) => `xabar:${error.message}`),
}))
vi.mock("@/lib/server/cache", () => ({
  cache: { del: vi.fn() },
  invalidateCache: vi.fn(),
  invalidateDealCache: vi.fn(),
}))
vi.mock("@/lib/server/db/cache", () => ({ invalidateEntityCache: vi.fn() }))
vi.mock("@/lib/server/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { pickStageMigrationTarget } from "@/lib/server/services/stage/stage-migration"
import { StageDeletionBlockedError, StageService } from "@/lib/server/services/stage/stage.service"

function pipelineStage(id: string, order: number, stageType: "normal" | "won" | "lost", deletedAt: Date | null = null) {
  return { id, pipelineId: "p-1", name: id, order, stageType, deletedAt }
}

describe("StageService.delete", () => {
  const service = new StageService()

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.findStagesByPipeline.mockResolvedValue([pipelineStage("s-1", 1, "normal"), pipelineStage("s-2", 2, "normal")])
  })

  function mockStage(entityType: string, stageType = "normal") {
    mocks.findStageById.mockResolvedValue({ id: "s-1", name: "s-1", stageType, pipelineId: "p-1", pipeline: { entityType } })
  }

  it("faol bitimi bor bosqichni o'chirmaydi va bitimlarga tegmaydi", async () => {
    mockStage("deals")
    mocks.deleteStageIfEmpty.mockResolvedValue(3)

    await expect(service.delete("s-1", "ws-1")).rejects.toThrow(/3 ta faol bitim/)
    await expect(service.delete("s-1", "ws-1")).rejects.toBeInstanceOf(StageDeletionBlockedError)
  })

  it("bitimlar voronkasidagi oxirgi ochiq bosqichni o'chirmaydi", async () => {
    mockStage("deals")
    mocks.findStagesByPipeline.mockResolvedValue([pipelineStage("s-1", 1, "normal"), pipelineStage("yutildi", 2, "won")])
    mocks.deleteStageIfEmpty.mockResolvedValue(0)

    await expect(service.delete("s-1", "ws-1")).rejects.toThrow("xabar:lead_stage_last_open")
    expect(mocks.deleteStageIfEmpty).not.toHaveBeenCalled()

    // Yopiq bosqich yagona bo'lsa ham o'chiriladi
    mockStage("deals", "won")
    await expect(service.delete("s-1", "ws-1")).resolves.toMatchObject({ deletedStageId: "s-1" })
  })

  it("lid voronkasi bosqichida lidlarni ko'chiradigan yo'ldan o'tadi", async () => {
    mockStage("leads")
    mocks.deleteLeadStage.mockResolvedValue({ deletedStageId: "s-1", fallbackStageId: "s-2", movedLeadsCount: 4 })

    await expect(service.delete("s-1", "ws-1")).resolves.toMatchObject({ fallbackStageId: "s-2", movedLeadsCount: 4 })
    expect(mocks.deleteLeadStage).toHaveBeenCalledWith({ workspaceId: "ws-1", stageId: "s-1", pipelineId: "p-1" })
    expect(mocks.deleteStageIfEmpty).not.toHaveBeenCalled()

    mocks.deleteLeadStage.mockRejectedValue(new Error("lead_stage_has_deals"))
    await expect(service.delete("s-1", "ws-1")).rejects.toThrow("xabar:lead_stage_has_deals")
  })

  it("ariza holatlariga bog'langan voronkada bosqich o'chirilmaydi", async () => {
    mockStage("applications")

    await expect(service.delete("s-1", "ws-1")).rejects.toBeInstanceOf(StageDeletionBlockedError)
    expect(mocks.deleteStageIfEmpty).not.toHaveBeenCalled()
  })
})

describe("pickStageMigrationTarget", () => {
  const stages = [
    pipelineStage("faol-1", 1, "normal"),
    pipelineStage("oxirgi-faol", 4, "normal", new Date()),
    pipelineStage("yutildi", 5, "won"),
    pipelineStage("yutqazildi", 6, "lost", new Date()),
  ]

  it("oxirgi faol bosqich o'chirilsa keyingi won bosqichni emas, faol bosqichni tanlaydi", () => {
    expect(pickStageMigrationTarget("oxirgi-faol", stages)?.id).toBe("faol-1")
  })

  it("bir xil turdagi bosqich qolmagan bo'lsa bitimni boshqa turga o'tkazmaydi", () => {
    expect(pickStageMigrationTarget("yutqazildi", stages)).toBeNull()
  })
})
