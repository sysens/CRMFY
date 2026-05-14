import { beforeEach, describe, expect, it, vi } from "vitest"

const pipelineFindFirstMock = vi.fn()
const workspaceFindUniqueMock = vi.fn()
const stageFindManyMock = vi.fn()
const stageFindFirstMock = vi.fn()
const stageUpsertMock = vi.fn()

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
      create: vi.fn(),
      aggregate: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}))

describe("lead-stages", () => {
  beforeEach(() => {
    workspaceFindUniqueMock.mockReset()
    workspaceFindUniqueMock.mockResolvedValue({ inboxRoutingMode: "centralized" })
    pipelineFindFirstMock.mockReset()
    stageFindManyMock.mockReset()
    stageFindFirstMock.mockReset()
    stageUpsertMock.mockReset()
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
})
