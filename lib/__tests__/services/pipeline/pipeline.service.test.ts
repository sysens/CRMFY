import { beforeEach, describe, expect, it, vi } from "vitest"

const org = vi.hoisted(() => ({ listSnapshot: vi.fn() }))
const repo = vi.hoisted(() => ({
  findPipelines: vi.fn(),
  wasDefaultPipelineCreated: vi.fn(),
  withDefaultPipelinesLock: vi.fn(async (_workspaceId: string, callback: (tx: string) => Promise<unknown>) => callback("tx")),
  findPipelineById: vi.fn(),
  createPipelineWithStages: vi.fn(),
  countActiveDealsInPipeline: vi.fn(),
  findStagesByPipelineId: vi.fn(),
  countLeadsInStages: vi.fn(),
  softDeletePipeline: vi.fn(),
}))

vi.mock("@/lib/server/services/pipeline/pipeline.repository", () => repo)
vi.mock("@/lib/server/db", () => ({ prisma: {} }))
vi.mock("@/lib/server/cache", () => ({
  withCache: vi.fn(async (_key: string, _ttl: number, query: () => Promise<unknown>) => query()),
  invalidateCache: vi.fn(),
  invalidateWorkspaceCache: vi.fn(),
  CACHE_TTL: { PIPELINES: 1 },
}))
vi.mock("@/lib/server/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/server/services/org-structure", () => ({ orgStructureService: org }))
vi.mock("@/lib/server/workspace-settings", () => ({
  getWorkspaceSettings: vi.fn(async () => ({ industry: "general", enabledModules: [] })),
}))

import {
  inferPipelineEntityType,
  PipelineDeletionBlockedError,
  PipelineService,
} from "@/lib/server/services/pipeline/pipeline.service"

const creator = { creatorId: "user-1", creatorName: "Admin", workspaceName: "Workspace" }

describe("PipelineService", () => {
  const service = new PipelineService()

  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(
      service as unknown as { normalizeScope: () => Promise<{ departmentId: null; orgUnitId: null }> },
      "normalizeScope"
    ).mockResolvedValue({ departmentId: null, orgUnitId: null })
    repo.createPipelineWithStages.mockResolvedValue({ id: "p-new" })
    repo.findPipelineById.mockResolvedValue({ id: "p-1", workspaceId: "ws-1" })
    repo.countActiveDealsInPipeline.mockResolvedValue(0)
  })

  it("yangi lid voronkasi standart bosqichlar bilan yaratiladi, bitim voronkasi bo'sh", async () => {
    await service.create({ workspaceId: "ws-1", name: "Filial lidlari", entityType: "leads" }, creator)
    await service.create({ workspaceId: "ws-1", name: "B2B", entityType: "deals" }, creator)

    const [leadsCall, dealsCall] = repo.createPipelineWithStages.mock.calls
    expect(leadsCall[1].map((stage: { name: string; stageType: string }) => [stage.name, stage.stageType])).toEqual([
      ["Yangi lid", "normal"],
      ["Aloqa qilindi", "normal"],
      ["Bitimga o'tdi", "won"],
      ["Keraksiz", "lost"],
    ])
    expect(leadsCall[1][0]).toMatchObject({ ...creator, pipelineName: "Filial lidlari" })
    expect(dealsCall[1]).toEqual([])
  })

  it("turi berilmasa faqat butun \"lid\" so'zini lid voronkasi deb biladi", () => {
    for (const name of ["Lidlar", "Filial lidlari", "Lid", "New leads", "Call Center"]) {
      expect([name, inferPipelineEntityType(name)]).toEqual([name, "leads"])
    }
    for (const name of ["Liderlar", "Konsolidatsiya", "Validatsiya", "Lidlar sotuvi", "Yangi mijozlar"]) {
      expect([name, inferPipelineEntityType(name)]).toEqual([name, "deals"])
    }
  })

  it("standart bo'lim voronkasini faqat bir marta yaratadi: o'chirilgani qaytib kelmaydi", async () => {
    org.listSnapshot.mockResolvedValue({
      flatUnits: [{ id: "ou-cc", type: "DEPARTMENT", name: "Call Center", compatibility: { departmentId: "dep-1" } }],
    })
    repo.findPipelines.mockResolvedValue([{ id: "p-deals", entityType: "deals" }])

    repo.wasDefaultPipelineCreated.mockResolvedValue(false)
    await service.listWithDefault("ws-1", "user-1", "Admin", "Workspace")
    expect(repo.createPipelineWithStages).toHaveBeenCalledTimes(1)
    expect(repo.createPipelineWithStages.mock.calls[0]).toEqual([
      expect.objectContaining({ name: "Call Center voronkasi", entityType: "leads", orgUnitId: "ou-cc" }),
      expect.any(Array),
      "tx",
    ])

    repo.createPipelineWithStages.mockClear()
    repo.wasDefaultPipelineCreated.mockResolvedValue(true)
    await service.listWithDefault("ws-1", "user-1", "Admin", "Workspace")
    expect(repo.createPipelineWithStages).not.toHaveBeenCalled()

    // Bitimlar bo'limi voronkasiz ishlamaydi — oxirgisi o'chirilsa standarti yaratiladi
    repo.findPipelines.mockResolvedValue([{ id: "p-leads", entityType: "leads" }])
    await service.listWithDefault("ws-1", "user-1", "Admin", "Workspace")
    expect(repo.createPipelineWithStages.mock.calls.map(([data]) => data.entityType)).toEqual(["deals"])
  })

  it("bosqichlarida lid bor voronkani o'chirmaydi", async () => {
    repo.findStagesByPipelineId.mockResolvedValue([{ id: "__lead_stage__:ws-1:NEW" }, { id: "s-custom" }])
    repo.countLeadsInStages.mockResolvedValue(2)

    const error = await service.delete("p-1", "ws-1").catch((err: unknown) => err)

    expect(error).toBeInstanceOf(PipelineDeletionBlockedError)
    expect(error).toMatchObject({ code: "PIPELINE_HAS_LEADS", leadsCount: 2, activeDealsCount: 0 })
    expect(repo.countLeadsInStages).toHaveBeenCalledWith("ws-1", ["s-custom"])
    expect(repo.softDeletePipeline).not.toHaveBeenCalled()

    repo.countLeadsInStages.mockResolvedValue(0)
    await service.delete("p-1", "ws-1")
    expect(repo.softDeletePipeline).toHaveBeenCalledTimes(1)
  })
})
