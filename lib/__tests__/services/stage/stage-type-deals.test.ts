import { beforeEach, describe, expect, it, vi } from "vitest"

const tx = vi.hoisted(() => ({
  stage: { update: vi.fn() },
  deal: { findMany: vi.fn(), updateMany: vi.fn() },
}))
vi.mock("@/lib/server/db", () => ({
  prisma: { $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)) },
}))

import { updateDealStageType } from "@/lib/server/services/stage/stage.repository"

describe("updateDealStageType", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    tx.deal.findMany.mockResolvedValue([{ id: "d-1" }])
  })

  const inStage = (status: string) => ({ workspaceId: "ws-1", stageId: "s-1", deletedAt: null, status: { not: status } })

  it("yutilgan turga o'tganda bitimlarni yopadi, mavjud yopilish sanasini saqlaydi", async () => {
    tx.stage.update.mockResolvedValue({ id: "s-1", name: "Shartnoma", stageType: "won" })

    const result = await updateDealStageType("s-1", "ws-1", { stageType: "won" })

    expect(result.dealIds).toEqual(["d-1"])
    const [withoutDate, withDate] = tx.deal.updateMany.mock.calls.map(([args]) => args)
    expect(withoutDate.where).toEqual({ ...inStage("won"), closedAt: null })
    expect(withoutDate.data).toEqual({ status: "won", version: { increment: 1 }, closedAt: expect.any(Date) })
    expect(withDate).toEqual({ where: inStage("won"), data: { status: "won", version: { increment: 1 } } })
  })

  it("oddiy turga qaytganda bitimlarni qayta ochadi", async () => {
    tx.stage.update.mockResolvedValue({ id: "s-1", name: "Shartnoma", stageType: "normal" })

    await updateDealStageType("s-1", "ws-1", { stageType: "normal" })

    expect(tx.deal.updateMany.mock.calls).toEqual([
      [{ where: inStage("open"), data: { status: "open", version: { increment: 1 }, closedAt: null } }],
    ])
  })
})
