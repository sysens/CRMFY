import { beforeEach, describe, expect, it, vi } from "vitest"

const repo = vi.hoisted(() => ({
  findStageById: vi.fn(),
  findStagesByPipeline: vi.fn(),
  reorderStages: vi.fn(),
  updateStage: vi.fn(),
  updateDealStageType: vi.fn(),
  isStageNameTaken: vi.fn(),
}))

vi.mock("@/lib/server/services/stage/stage.repository", () => repo)
vi.mock("@/lib/server/db", () => ({ prisma: {} }))
vi.mock("@/lib/server/cache", () => ({
  cache: { del: vi.fn() },
  invalidateCache: vi.fn(),
  invalidateDealCache: vi.fn(),
}))
vi.mock("@/lib/server/db/cache", () => ({ invalidateEntityCache: vi.fn() }))
vi.mock("@/lib/server/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { LastOpenStageError, StageNameTakenError, StageService } from "@/lib/server/services/stage/stage.service"

describe("StageService.update tartibi", () => {
  const service = new StageService()

  beforeEach(() => {
    vi.clearAllMocks()
    // Eski xatodan qolgan takror raqamlar: b va c ikkalasi ham 2
    repo.findStagesByPipeline.mockResolvedValue([
      { id: "a", order: 1 },
      { id: "b", order: 2 },
      { id: "c", order: 2 },
      { id: "d", order: 4 },
    ])
    repo.findStageById.mockImplementation(async (id: string) => ({ id, pipelineId: "p-1" }))
    repo.updateStage.mockImplementation(async (id: string) => ({ id }))
    repo.isStageNameTaken.mockResolvedValue(false)
  })

  const savedOrder = () => repo.reorderStages.mock.calls[0][2].map((item: { id: string; order: number }) => [item.id, item.order])

  it("bosqichni so'ralgan o'ringa qo'yadi va hammasini takrorsiz qayta raqamlaydi", async () => {
    await service.update("d", "ws-1", { order: 2 })

    expect(repo.reorderStages).toHaveBeenCalledTimes(1)
    expect(savedOrder()).toEqual([["a", 1], ["d", 2], ["b", 3], ["c", 4]])
    // Raqam alohida yozilmaydi: aks holda surilgan tartib ustidan yozilib ketadi
    expect(repo.updateStage).toHaveBeenCalledWith("d", "ws-1", {})
  })

  it("chegaradan tashqari raqam oxiriga yoki boshiga qo'yadi", async () => {
    await service.update("a", "ws-1", { order: 99 })
    expect(savedOrder().map(([id]: [string, number]) => id)).toEqual(["b", "c", "d", "a"])

    repo.reorderStages.mockClear()
    await service.update("c", "ws-1", { order: 0 })
    expect(savedOrder().map(([id]: [string, number]) => id)).toEqual(["c", "a", "b", "d"])
  })

  it("turi o'zgarsa faqat bitim voronkasida bitimlar statusini moslaydi", async () => {
    repo.updateDealStageType.mockResolvedValue({ stage: { id: "b", pipelineId: "p-1" }, dealIds: ["d-1"] })
    const mockStage = (entityType: string) =>
      repo.findStageById.mockResolvedValue({ id: "b", pipelineId: "p-1", stageType: "normal", pipeline: { entityType } })

    mockStage("deals")
    await expect(service.update("b", "ws-1", { stageType: "won" })).resolves.toMatchObject({ id: "b", updatedDealsCount: 1 })
    expect(repo.updateDealStageType).toHaveBeenCalledWith("b", "ws-1", { stageType: "won" })
    expect(repo.updateStage).not.toHaveBeenCalled()

    // Tur o'zgarmagan yoki lid voronkasi — bitimlarga tegilmaydi
    repo.findStagesByPipeline.mockResolvedValue([
      { id: "a", name: "a", stageType: "normal", order: 1 },
      { id: "b", name: "b", stageType: "normal", order: 2 },
    ])
    await service.update("b", "ws-1", { name: "Yangi nom", stageType: "normal" })
    mockStage("leads")
    await service.update("b", "ws-1", { stageType: "won" })
    expect(repo.updateDealStageType).toHaveBeenCalledTimes(1)
    expect(repo.updateStage).toHaveBeenCalledTimes(2)
  })

  it("oxirgi ochiq bosqichni yopuvchi turga o'tkazmaydi va so'rovdan hech narsani saqlamaydi", async () => {
    const row = (id: string, stageType: string) => ({ id, name: id, stageType, order: 1 })
    const setPipeline = (entityType: string, stages: Array<ReturnType<typeof row>>) => {
      repo.findStageById.mockResolvedValue({ ...stages[0], pipelineId: "p-1", pipeline: { entityType } })
      repo.findStagesByPipeline.mockResolvedValue(stages)
    }

    setPipeline("deals", [row("b", "normal"), row("yutildi", "won")])
    await expect(service.update("b", "ws-1", { stageType: "lost", order: 2 })).rejects.toBeInstanceOf(LastOpenStageError)

    // Standart lid ustunlari bazada "normal" turadi: konvertatsiya, keraksiz va saralanmaganlar ochiq bosqich emas
    setPipeline("leads", [
      row("b", "normal"),
      row("__lead_stage__:ws-1:UNASSIGNED", "normal"),
      row("__lead_stage__:ws-1:CONVERTED", "normal"),
      row("__lead_stage__:ws-1:JUNK", "normal"),
    ])
    await expect(service.update("b", "ws-1", { stageType: "won" })).rejects.toBeInstanceOf(LastOpenStageError)
    expect(repo.reorderStages).not.toHaveBeenCalled()
    expect(repo.updateStage).not.toHaveBeenCalled()
    expect(repo.updateDealStageType).not.toHaveBeenCalled()

    // Yopiq bosqich boshqa yopuvchi turga o'taveradi
    setPipeline("leads", [row("yutildi", "won"), row("b", "normal")])
    await expect(service.update("yutildi", "ws-1", { stageType: "lost" })).resolves.toMatchObject({ id: "yutildi" })
  })

  it("band nomga o'zgartirmaydi, avvaldan takror nomli bosqichni esa tahrirlatadi", async () => {
    repo.findStageById.mockResolvedValue({ id: "b", name: "Taklif", pipelineId: "p-1", pipeline: { entityType: "deals" } })
    repo.isStageNameTaken.mockResolvedValue(true)

    await expect(service.update("b", "ws-1", { name: "Aloqa", order: 1 })).rejects.toBeInstanceOf(StageNameTakenError)
    expect(repo.isStageNameTaken).toHaveBeenCalledWith("ws-1", "p-1", "Aloqa", "b")
    expect(repo.reorderStages).not.toHaveBeenCalled()
    expect(repo.updateStage).not.toHaveBeenCalled()

    await service.update("b", "ws-1", { name: "Taklif", color: "#fff" })
    expect(repo.updateStage).toHaveBeenCalledWith("b", "ws-1", { name: "Taklif", color: "#fff" })
  })

  it("faqat nom yoki rang o'zgarsa tartibga tegmaydi", async () => {
    await service.update("b", "ws-1", { name: "Yangi nom", color: "#fff" })

    expect(repo.reorderStages).not.toHaveBeenCalled()
    expect(repo.updateStage).toHaveBeenCalledWith("b", "ws-1", { name: "Yangi nom", color: "#fff" })
  })
})
