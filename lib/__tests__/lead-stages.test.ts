import { beforeEach, describe, expect, it, vi } from "vitest"

const pipelineFindFirstMock = vi.fn()
const workspaceFindUniqueMock = vi.fn()
const stageFindManyMock = vi.fn()
const stageFindFirstMock = vi.fn()
const stageUpsertMock = vi.fn()
const stageCountMock = vi.fn()
const stageCreateMock = vi.fn()
const stageCreateManyMock = vi.fn()
const stageUpdateMock = vi.fn()
const leadUpdateManyMock = vi.fn()

vi.mock("@/lib/server/db", () => ({
  prisma: {
    workspace: {
      findUnique: workspaceFindUniqueMock,
    },
    pipeline: {
      findFirst: pipelineFindFirstMock,
      create: vi.fn(),
    },
    stage: {
      findMany: stageFindManyMock,
      upsert: stageUpsertMock,
      findFirst: stageFindFirstMock,
      count: stageCountMock,
      create: stageCreateMock,
      createMany: stageCreateManyMock,
      aggregate: vi.fn(async () => ({ _max: { order: 4 } })),
      update: stageUpdateMock,
      updateMany: vi.fn(),
    },
    deal: {
      count: vi.fn(async () => 0),
      findFirst: vi.fn(async () => null),
    },
    $transaction: vi.fn(async (work: Promise<unknown>[] | ((tx: unknown) => Promise<unknown>)) =>
      Array.isArray(work)
        ? Promise.all(work)
        : work({ lead: { updateMany: leadUpdateManyMock }, stage: { update: stageUpdateMock } })
    ),
  },
}))

const invalidateCacheMock = vi.fn()
vi.mock("@/lib/server/cache", () => ({ invalidateCache: invalidateCacheMock }))

describe("lead-stages", () => {
  beforeEach(() => {
    invalidateCacheMock.mockReset()
    stageCountMock.mockReset()
    stageCreateMock.mockReset()
    workspaceFindUniqueMock.mockReset()
    workspaceFindUniqueMock.mockResolvedValue({ inboxRoutingMode: "centralized" })
    pipelineFindFirstMock.mockReset()
    stageFindManyMock.mockReset()
    stageFindManyMock.mockResolvedValue([])
    stageFindFirstMock.mockReset()
    stageUpsertMock.mockReset()
    stageUpdateMock.mockReset()
  })

  it("generated workspace-scoped default stage id ni semantic statusga normalize qiladi", async () => {
    const { normalizeLeadStageId } = await import("@/lib/server/lead-stages")

    expect(normalizeLeadStageId("__lead_stage__:ws-1:NEW")).toBe("NEW")
    expect(normalizeLeadStageId("__lead_stage__:ws-1:CONTACTED")).toBe("CONTACTED")
  })

  it("pipelineId berilmasa yashirin lead pipeline yaratmaydi", async () => {
    const { listLeadStages } = await import("@/lib/server/lead-stages")

    const stages = await listLeadStages("ws-1")

    expect(workspaceFindUniqueMock).toHaveBeenCalledWith({
      where: { id: "ws-1" },
      select: { inboxRoutingMode: true },
    })
    expect(pipelineFindFirstMock).not.toHaveBeenCalled()
    expect(stageFindManyMock).not.toHaveBeenCalled()
    expect(stageUpsertMock).not.toHaveBeenCalled()
    expect(stages[0]).toMatchObject({
      id: "UNASSIGNED",
      isCustom: false,
    })
    expect(stages[1]).toMatchObject({
      id: "NEW",
      isCustom: false,
    })
  })

  it("pipeline ichida UNASSIGNED row bo'lmasa Saralanmaganlar stage'ini virtual qo'shadi", async () => {
    stageFindManyMock.mockResolvedValue([
      {
        id: "NEW",
        name: "Yangi lid",
        color: "#3b82f6",
        order: 1,
        stageType: "normal",
      },
      {
        id: "CONTACTED",
        name: "Aloqa qilindi",
        color: "#f59e0b",
        order: 2,
        stageType: "normal",
      },
    ])

    const { listLeadStages } = await import("@/lib/server/lead-stages")
    const stages = await listLeadStages("ws-1", "pipeline-call-center")

    expect(stageFindManyMock).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        workspaceId: "ws-1",
        pipelineId: "pipeline-call-center",
      }),
    }))
    expect(stages.map((stage) => stage.id)).toEqual(["UNASSIGNED", "NEW", "CONTACTED"])
    expect(stages[0]).toMatchObject({
      name: "Saralanmaganlar",
      isCustom: false,
    })
  })

  it("per-user inbox routing rejimida UNASSIGNED stage'ini yashiradi", async () => {
    workspaceFindUniqueMock.mockResolvedValue({ inboxRoutingMode: "per_user" })
    stageFindManyMock.mockResolvedValue([
      {
        id: "__lead_stage__:ws-1:UNASSIGNED",
        name: "Saralanmaganlar",
        color: "#94a3b8",
        order: 0,
        stageType: "normal",
      },
      {
        id: "stage_new",
        name: "Yangi bosqich",
        color: "#3b82f6",
        order: 1,
        stageType: "normal",
      },
    ])

    const { listLeadStages } = await import("@/lib/server/lead-stages")
    const stages = await listLeadStages("ws-1", "pipeline-call-center")

    expect(stages.map((stage) => stage.id)).toEqual(["stage_new"])
  })

  it("default lead stage automation uchun semantic idni real stage rowga materialize qiladi", async () => {
    pipelineFindFirstMock.mockResolvedValue({ id: "pipeline-call-center" })
    stageFindFirstMock.mockResolvedValue(null)
    stageUpsertMock.mockResolvedValue({ id: "__lead_stage__:ws-1:UNASSIGNED" })

    const { ensureDefaultLeadStageForPipeline } = await import("@/lib/server/lead-stages")
    const stageId = await ensureDefaultLeadStageForPipeline({
      workspaceId: "ws-1",
      pipelineId: "pipeline-call-center",
      stageId: "UNASSIGNED",
      creatorId: "user-1",
    })

    expect(stageId).toBe("__lead_stage__:ws-1:UNASSIGNED")
    expect(stageFindFirstMock).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        workspaceId: "ws-1",
        pipelineId: "pipeline-call-center",
        id: { in: ["UNASSIGNED", "__lead_stage__:ws-1:UNASSIGNED"] },
      }),
    }))
    expect(stageUpsertMock).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "__lead_stage__:ws-1:UNASSIGNED" },
      create: expect.objectContaining({
        id: "__lead_stage__:ws-1:UNASSIGNED",
        name: "Saralanmaganlar",
        creatorId: "user-1",
      }),
    }))
  })

  it("standart bosqichni boshqa voronkadan tortib olmaydi", async () => {
    pipelineFindFirstMock.mockResolvedValue({ id: "pipeline-new", entityType: "leads" })
    // 1-so'rov: shu voronkada yo'q; 2-so'rov: boshqa tirik voronkada bor
    stageFindFirstMock.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "__lead_stage__:ws-1:NEW" })

    const { ensureDefaultLeadStageForPipeline } = await import("@/lib/server/lead-stages")
    await expect(
      ensureDefaultLeadStageForPipeline({ workspaceId: "ws-1", pipelineId: "pipeline-new", stageId: "NEW" })
    ).rejects.toThrow("lead_stage_default_in_other_pipeline")

    expect(stageUpsertMock).not.toHaveBeenCalled()
  })

  it("bosqichsiz voronkada bitta standart bosqich so'ralsa qolganlari ham saqlanadi va kesh tozalanadi", async () => {
    pipelineFindFirstMock.mockResolvedValue({ id: "pipeline-new", entityType: "leads" })
    stageCountMock.mockResolvedValue(0)
    // CONTACTED boshqa voronkada band — u oddiy qator sifatida qo'shiladi
    stageFindFirstMock.mockImplementation(async ({ where }: { where: { id: { in: string[] }; pipelineId: unknown } }) =>
      where.id.in.includes("CONTACTED") && typeof where.pipelineId === "object" ? { id: "busy" } : null
    )
    stageUpsertMock.mockImplementation(async ({ where }: { where: { id: string } }) => ({ id: where.id }))

    const { ensureDefaultLeadStageForPipeline } = await import("@/lib/server/lead-stages")
    const stageId = await ensureDefaultLeadStageForPipeline({
      workspaceId: "ws-1",
      pipelineId: "pipeline-new",
      stageId: "NEW",
    })

    expect(stageId).toBe("__lead_stage__:ws-1:NEW")
    expect(stageUpsertMock.mock.calls.map(([args]) => args.where.id)).toEqual([
      "__lead_stage__:ws-1:NEW",
      "__lead_stage__:ws-1:CONVERTED",
      "__lead_stage__:ws-1:JUNK",
    ])
    expect(stageCreateMock).toHaveBeenCalledTimes(1)
    expect(stageCreateMock.mock.calls[0][0].data).toMatchObject({ pipelineId: "pipeline-new", name: "Aloqa qilindi" })
    expect(invalidateCacheMock).toHaveBeenCalledWith("pipelines:ws-1")
  })

  it("won turidagi bosqich (cuid id bilan ham) konvertatsiya bosqichi hisoblanadi", async () => {
    stageFindManyMock.mockResolvedValue([
      { id: "stage_new", name: "Yangi lid", color: "#3b82f6", order: 1, stageType: "normal" },
      { id: "stage_won", name: "Bitimga o'tdi", color: "#10b981", order: 3, stageType: "won" },
    ])
    stageFindFirstMock.mockResolvedValueOnce({ id: "stage_won" }).mockResolvedValueOnce(null)

    const { isConversionLeadStage, listLeadStages } = await import("@/lib/server/lead-stages")
    const stages = await listLeadStages("ws-1", "pipeline-call-center")

    expect(stages.find((stage) => stage.id === "stage_won")?.isConversion).toBe(true)
    expect(stages.find((stage) => stage.id === "stage_new")?.isConversion).toBe(false)
    expect(await isConversionLeadStage("ws-1", "stage_won")).toBe(true)
    expect(await isConversionLeadStage("ws-1", "stage_new")).toBe(false)
    expect(await isConversionLeadStage("ws-1", "CONVERTED")).toBe(true)
    expect(await isConversionLeadStage("ws-1", undefined)).toBe(false)
  })

  it("bosqichsiz voronkaga birinchi bosqich qo'shilganda standart ustunlar ham saqlanadi", async () => {
    pipelineFindFirstMock.mockResolvedValue({ id: "pipeline-new", entityType: "leads" })
    stageCountMock.mockResolvedValue(0)
    stageFindFirstMock.mockResolvedValue(null)
    stageCreateMock.mockResolvedValue({ id: "stage_x", name: "Uchrashuv", color: "#000000", order: 5 })

    const { createLeadStage } = await import("@/lib/server/lead-stages")
    await createLeadStage({ workspaceId: "ws-1", creatorId: "user-1", pipelineId: "pipeline-new", name: "Uchrashuv" })

    const seeded = stageCreateManyMock.mock.calls[0][0].data as Array<{ name: string; stageType: string }>
    expect(seeded.map((stage) => [stage.name, stage.stageType])).toEqual([
      ["Yangi lid", "normal"],
      ["Aloqa qilindi", "normal"],
      ["Bitimga o'tdi", "won"],
      ["Keraksiz", "lost"],
    ])
    expect(stageCreateManyMock.mock.invocationCallOrder[0]).toBeLessThan(stageCreateMock.mock.invocationCallOrder[0])
  })

  it("yangi bosqich yopuvchilardan oldinga, tartibi o'zgartirilgani aytilgan o'ringa tushadi — raqamlar takrorlanmaydi", async () => {
    const rows = [
      { id: "stage_new", stageType: "normal" },
      { id: "stage_won", stageType: "won" },
      { id: "stage_lost", stageType: "lost" },
    ]
    pipelineFindFirstMock.mockResolvedValue({ id: "pipeline-new", entityType: "leads" })
    stageCountMock.mockResolvedValue(3)
    stageFindFirstMock.mockResolvedValue(null)
    stageFindManyMock.mockResolvedValue([...rows, { id: "stage_x", stageType: "normal" }])
    stageCreateMock.mockResolvedValue({ id: "stage_x", name: "Uchrashuv", color: "#000000", order: 5 })
    const savedOrder = () =>
      stageUpdateMock.mock.calls
        .filter(([args]) => args.data.order !== undefined)
        .map(([args]) => [args.where.id, args.data.order])

    const { createLeadStage, updateLeadStage } = await import("@/lib/server/lead-stages")
    const params = { workspaceId: "ws-1", creatorId: "user-1", pipelineId: "pipeline-new", name: "Uchrashuv" }
    expect((await createLeadStage(params)).order).toBe(2)
    expect(savedOrder()).toEqual([["stage_new", 1], ["stage_x", 2], ["stage_won", 3], ["stage_lost", 4]])

    stageUpdateMock.mockClear()
    stageFindManyMock.mockResolvedValue([{ id: "__lead_stage__:ws-1:UNASSIGNED", stageType: "normal" }, ...rows])
    stageFindFirstMock.mockResolvedValueOnce({ id: "stage_lost", name: "Keraksiz", color: "#000000", order: 3 })
    stageUpdateMock.mockResolvedValue({ id: "stage_lost", name: "Keraksiz", color: "#000000", order: 3, stageType: "lost" })
    expect((await updateLeadStage({ ...params, name: "Keraksiz", stageId: "stage_lost", order: 1 })).order).toBe(1)
    expect(savedOrder()).toEqual([
      ["__lead_stage__:ws-1:UNASSIGNED", 0],
      ["stage_lost", 1],
      ["stage_new", 2],
      ["stage_won", 3],
    ])
  })

  it("takror nom xatosida ham saqlangan standart ustunlar uchun voronkalar keshi tozalanadi", async () => {
    pipelineFindFirstMock.mockResolvedValue({ id: "pipeline-new", entityType: "leads" })
    stageCountMock.mockResolvedValue(0)
    stageFindFirstMock.mockResolvedValue({ id: "stage_new" })

    const { createLeadStage } = await import("@/lib/server/lead-stages")
    await expect(
      createLeadStage({ workspaceId: "ws-1", creatorId: "user-1", pipelineId: "pipeline-new", name: "Yangi lid" })
    ).rejects.toThrow("lead_stage_duplicate")

    expect(stageCreateMock).not.toHaveBeenCalled()
    expect(invalidateCacheMock).toHaveBeenCalledWith("pipelines:ws-1")
  })

  it("o'chirilgan bosqich lidlari yashirin yoki won ustunga emas, faol ustunga ko'chadi", async () => {
    pipelineFindFirstMock.mockResolvedValue({ id: "pipeline-call-center", entityType: "leads" })
    stageFindFirstMock.mockResolvedValue({ id: "stage_custom", stageType: "normal" })
    stageFindManyMock.mockResolvedValue([
      { id: "__lead_stage__:ws-1:UNASSIGNED", stageType: "normal" },
      { id: "stage_won", stageType: "won" },
      { id: "__lead_stage__:ws-1:JUNK", stageType: "normal" },
      { id: "stage_new", stageType: "normal" },
    ])
    leadUpdateManyMock.mockResolvedValue({ count: 3 })

    const { deleteLeadStage } = await import("@/lib/server/lead-stages")
    const result = await deleteLeadStage({
      workspaceId: "ws-1",
      stageId: "stage_custom",
      pipelineId: "pipeline-call-center",
    })

    expect(result).toEqual({ deletedStageId: "stage_custom", fallbackStageId: "stage_new", movedLeadsCount: 3 })
    expect(leadUpdateManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { workspaceId: "ws-1", deletedAt: null, status: "stage_custom" },
        data: expect.objectContaining({ status: "stage_new" }),
      })
    )
  })

  it("oxirgi ochiq bosqich o'chirilmaydi: lidlar \"Keraksiz\"ga tushib qolardi", async () => {
    pipelineFindFirstMock.mockResolvedValue({ id: "pipeline-call-center", entityType: "leads" })
    stageFindFirstMock.mockResolvedValue({ id: "stage_new", stageType: "normal" })
    stageFindManyMock.mockResolvedValue([
      { id: "stage_won", stageType: "won" },
      { id: "stage_junk", stageType: "lost" },
    ])
    leadUpdateManyMock.mockClear()

    const { deleteLeadStage } = await import("@/lib/server/lead-stages")
    await expect(
      deleteLeadStage({ workspaceId: "ws-1", stageId: "stage_new", pipelineId: "pipeline-call-center" })
    ).rejects.toThrow("lead_stage_last_open")
    expect(leadUpdateManyMock).not.toHaveBeenCalled()
  })

  it("yagona konvertatsiya bosqichi o'chirilmaydi: bitimga o'tgan lidlar unda turadi", async () => {
    pipelineFindFirstMock.mockResolvedValue({ id: "pipeline-call-center", entityType: "leads" })
    stageFindFirstMock.mockResolvedValue({ id: "stage_won", stageType: "won" })
    stageFindManyMock.mockResolvedValue([{ id: "stage_new", stageType: "normal" }])
    leadUpdateManyMock.mockReset().mockResolvedValue({ count: 0 })
    const { deleteLeadStage } = await import("@/lib/server/lead-stages")
    const remove = () => deleteLeadStage({ workspaceId: "ws-1", stageId: "stage_won", pipelineId: "pipeline-call-center" })

    stageCountMock.mockResolvedValueOnce(0)
    await expect(remove()).rejects.toThrow("lead_stage_conversion_locked")
    expect(stageUpdateMock).not.toHaveBeenCalled()

    stageCountMock.mockResolvedValueOnce(1)
    await expect(remove()).resolves.toMatchObject({ deletedStageId: "stage_won" })
  })

  describe("reorderLeadStages", () => {
    const reorder = async (orderedIds: string[]) => {
      const { reorderLeadStages } = await import("@/lib/server/lead-stages")
      await reorderLeadStages({ workspaceId: "ws-1", creatorId: "user-1", pipelineId: "p-1", orderedIds })
    }
    const savedOrder = () => stageUpdateMock.mock.calls.map(([args]) => [args.where.id, args.data.order])

    beforeEach(() => {
      pipelineFindFirstMock.mockResolvedValue({ id: "p-1", entityType: "leads" })
    })

    it("ustunlarni takrorsiz raqamlaydi va semantik ID'ni voronkadagi qatorga bog'laydi", async () => {
      stageFindFirstMock.mockResolvedValue({ id: "__lead_stage__:ws-1:NEW" })
      stageCountMock.mockResolvedValue(3)
      await reorder(["stage_a", "NEW", "stage_b"])

      expect(savedOrder()).toEqual([["stage_a", 1], ["__lead_stage__:ws-1:NEW", 2], ["stage_b", 3]])
      expect(stageUpdateMock.mock.calls[0][0].where).toEqual({ id: "stage_a", workspaceId: "ws-1", pipelineId: "p-1" })
      expect(invalidateCacheMock).toHaveBeenCalledWith("pipelines:ws-1")
    })

    it("qatori boshqa voronkada turgan Saralanmaganlar ustunini o'tkazib yuboradi", async () => {
      stageFindFirstMock.mockResolvedValue({ id: "__lead_stage__:ws-1:UNASSIGNED" })
      stageCountMock.mockResolvedValue(2)
      await reorder(["UNASSIGNED", "stage_b", "stage_a"])

      expect(savedOrder()).toEqual([["stage_b", 1], ["stage_a", 2]])
    })

    it("begona yoki o'chirilgan bosqich bo'lsa hech narsani o'zgartirmaydi", async () => {
      stageCountMock.mockResolvedValue(1)
      await expect(reorder(["stage_a", "stage_other"])).rejects.toThrow("lead_stage_not_found")
      expect(stageUpdateMock).not.toHaveBeenCalled()
    })
  })
})
