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

  it("pipelineId berilmasa yashirin lead pipeline yaratmaydi", async () => {
    const { listLeadStages } = await import("@/lib/server/lead-stages")

    const stages = await listLeadStages("ws-1")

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
})
