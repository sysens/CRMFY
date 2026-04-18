import { beforeEach, describe, expect, it, vi } from "vitest"

const pipelineFindFirstMock = vi.fn()
const stageFindManyMock = vi.fn()
const stageUpsertMock = vi.fn()

vi.mock("@/lib/server/db", () => ({
  prisma: {
    pipeline: {
      findFirst: pipelineFindFirstMock,
      create: vi.fn(),
    },
    stage: {
      findMany: stageFindManyMock,
      upsert: stageUpsertMock,
      findFirst: vi.fn(),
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
    pipelineFindFirstMock.mockReset()
    stageFindManyMock.mockReset()
    stageUpsertMock.mockReset()
  })

  it("generated workspace-scoped default stage id ni semantic statusga normalize qiladi", async () => {
    const { normalizeLeadStageId } = await import("@/lib/server/lead-stages")

    expect(normalizeLeadStageId("__lead_stage__:ws-1:NEW")).toBe("NEW")
    expect(normalizeLeadStageId("__lead_stage__:ws-1:CONTACTED")).toBe("CONTACTED")
  })

  it("default lead stage rowlari workspace-safe id bilan upsert qilinadi", async () => {
    const { listLeadStages } = await import("@/lib/server/lead-stages")

    pipelineFindFirstMock.mockResolvedValue({ id: "pipeline-1" })
    stageFindManyMock
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          id: "__lead_stage__:ws-1:NEW",
          name: "Yangi",
          color: "#3b82f6",
          order: 1,
          stageType: "normal",
        },
        {
          id: "__lead_stage__:ws-1:CONTACTED",
          name: "Bog'lanildi",
          color: "#f59e0b",
          order: 2,
          stageType: "normal",
        },
      ])

    const stages = await listLeadStages("ws-1")

    expect(stageUpsertMock).toHaveBeenCalled()
    expect(stageUpsertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "__lead_stage__:ws-1:NEW" },
      }),
    )
    expect(stages[0]).toMatchObject({
      id: "NEW",
      isCustom: false,
    })
    expect(stages[1]).toMatchObject({
      id: "CONTACTED",
      isCustom: false,
    })
  })
})
