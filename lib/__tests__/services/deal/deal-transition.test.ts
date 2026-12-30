import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  stageFindFirst: vi.fn(),
  dealFindFirst: vi.fn(),
  dealUpdate: vi.fn(),
  dealUpdateMany: vi.fn(),
  invalidateDealCaches: vi.fn(),
  emitEvent: vi.fn(),
}))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    stage: { findFirst: mocks.stageFindFirst },
    deal: {
      findFirst: mocks.dealFindFirst,
      update: mocks.dealUpdate,
      updateMany: mocks.dealUpdateMany,
    },
  },
}))
vi.mock("@/lib/server/services/deal/deal.service", () => ({ invalidateDealCaches: mocks.invalidateDealCaches }))
vi.mock("@/lib/server/events", () => ({ emitEvent: mocks.emitEvent, recordTimelineEvent: vi.fn() }))
vi.mock("@/lib/server/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/server/services/org-structure", () => ({
  orgStructureService: { getWorkspaceRootOrgUnitId: vi.fn(async () => "org-root") },
}))

import type { AutomationContext } from "@/lib/server/automations/types"
import { handleUpdateCrmItemAction } from "@/lib/server/automations/workflow-item-actions"
import { handleChangeStageAction } from "@/lib/server/automations/workflow-stage-actions"
import { changeDealStatus, moveDealToStage } from "@/lib/server/services/deal/deal-transition"

function stage(overrides: Record<string, unknown> = {}) {
  return { id: "s-won", name: "Yutildi", stageType: "won", pipelineId: "p-2", pipeline: { orgUnitId: null }, ...overrides }
}

const input = { workspaceId: "ws-1", dealId: "deal-1", stageId: "s-won" }

describe("moveDealToStage", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.stageFindFirst.mockResolvedValue(stage())
    mocks.dealFindFirst.mockResolvedValue({ stageId: "s-1", pipelineId: "p-1", status: "open" })
    mocks.dealUpdateMany.mockResolvedValue({ count: 1 })
  })

  it("won bosqichga o'tgan bitimni yutilgan qilib yopadi va keshlarni tozalaydi", async () => {
    const move = await moveDealToStage(input)

    expect(move).toEqual({ fromStageId: "s-1", toStageId: "s-won", fromPipelineId: "p-1", toPipelineId: "p-2" })
    expect(mocks.dealUpdateMany).toHaveBeenCalledWith({
      where: { id: "deal-1", workspaceId: "ws-1", stageId: "s-1", deletedAt: null },
      data: expect.objectContaining({
        stageId: "s-won",
        pipelineId: "p-2",
        orgUnitId: "org-root",
        status: "won",
        closedAt: expect.any(Date),
        boardOrder: 0,
      }),
    })
    expect(mocks.invalidateDealCaches).toHaveBeenCalledWith("ws-1", ["deal-1"], ["p-1", "p-2"])
  })

  it("yopilgan bitim faol bosqichga qaytsa closedAt tozalanadi", async () => {
    mocks.stageFindFirst.mockResolvedValue(stage({ id: "s-2", name: "Muzokara", stageType: "normal" }))
    mocks.dealFindFirst.mockResolvedValue({ stageId: "s-won", pipelineId: "p-1", status: "won" })

    await moveDealToStage({ ...input, stageId: "s-2" })

    expect(mocks.dealUpdateMany.mock.calls[0][0].data).toMatchObject({ status: "open", closedAt: null })
  })

  it("bitim kutilgan bosqichdan ketgan bo'lsa ko'chirmaydi", async () => {
    expect(await moveDealToStage({ ...input, expectedStageId: "s-other" })).toBeNull()
    expect(mocks.dealUpdateMany).not.toHaveBeenCalled()
  })

  it("o'chirilgan voronka bosqichini qabul qilmaydi", async () => {
    mocks.stageFindFirst.mockImplementation(async ({ where }) => (where.pipeline?.deletedAt === null ? null : stage()))

    expect(await moveDealToStage(input)).toBeNull()
    expect(mocks.dealUpdateMany).not.toHaveBeenCalled()
  })
})

describe("robot amallari", () => {
  const context = {
    ctx: { workspaceId: "ws-1" },
    deal: { id: "deal-1", workspaceId: "ws-1", stageId: "s-1", pipelineId: "p-1", tags: [] },
  } as unknown as AutomationContext

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("bosqichni o'zgartirish bitimni yopadi va event chiqaradi", async () => {
    mocks.stageFindFirst.mockResolvedValue(stage())
    mocks.dealFindFirst.mockResolvedValue({ stageId: "s-1", pipelineId: "p-1", status: "open" })
    mocks.dealUpdateMany.mockResolvedValue({ count: 1 })

    await handleChangeStageAction({ stageId: "s-won" }, context)

    expect(mocks.dealUpdateMany.mock.calls[0][0].data).toMatchObject({ status: "won", closedAt: expect.any(Date) })
    expect(mocks.emitEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "deal.stage_changed",
        payload: expect.objectContaining({ fromStageId: "s-1", toStageId: "s-won", via: "automation" }),
      })
    )
  })

  it("elementni yangilashda value butun birlikda, noto'g'ri summa esa o'zgartirmaydi", async () => {
    mocks.dealFindFirst.mockResolvedValue({ valueCents: 100 })
    mocks.dealUpdate.mockResolvedValue({ valueCents: 150000000 })

    await handleUpdateCrmItemAction({ fieldsText: "value=1 500 000" }, context)
    await handleUpdateCrmItemAction({ fieldsText: "value=qimmat" }, context)

    expect(mocks.dealUpdate).toHaveBeenCalledTimes(1)
    expect(mocks.dealUpdate.mock.calls[0][0].data).toMatchObject({ valueCents: 150000000 })
  })

  it("elementni yangilashda status=lost yopilish sanasini yozadi", async () => {
    mocks.dealFindFirst.mockResolvedValue({ status: "open" })
    mocks.dealUpdate.mockResolvedValue({ status: "lost" })

    await handleUpdateCrmItemAction({ fieldsText: "status=lost" }, context)

    expect(mocks.dealUpdate.mock.calls[0][0].data).toMatchObject({
      status: "lost",
      closedAt: expect.any(Date),
      version: { increment: 1 },
    })
    expect(mocks.invalidateDealCaches).toHaveBeenCalledWith("ws-1", ["deal-1"], ["p-1"])
  })
})

describe("changeDealStatus", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("status=won yopilish sanasini ham yozadi, takroriy status esa sanani o'zgartirmaydi", async () => {
    mocks.dealFindFirst.mockResolvedValue({ status: "open", pipelineId: "p-1" })
    await changeDealStatus("ws-1", "deal-1", "won")
    expect(mocks.dealUpdate.mock.calls[0][0].data).toMatchObject({ status: "won", closedAt: expect.any(Date) })
    expect(mocks.invalidateDealCaches).toHaveBeenCalledTimes(1)

    mocks.dealFindFirst.mockResolvedValue({ status: "won", pipelineId: "p-1" })
    await changeDealStatus("ws-1", "deal-1", "won")
    expect(mocks.dealUpdate).toHaveBeenCalledTimes(1)
  })
})
