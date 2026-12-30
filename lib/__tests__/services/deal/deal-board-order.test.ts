import { beforeEach, describe, expect, it, vi } from "vitest"

interface Row {
  id: string
  boardOrder: number
  stageChangedAt: number
}

const db = vi.hoisted(() => ({
  findFirst: vi.fn(),
  findMany: vi.fn(),
  updateMany: vi.fn(),
  executeRaw: vi.fn(),
}))
vi.mock("@/lib/server/db", () => {
  const client = {
    deal: { findFirst: db.findFirst, findMany: db.findMany, updateMany: db.updateMany },
    $executeRaw: db.executeRaw,
  }
  return { prisma: { ...client, $transaction: (run: (tx: typeof client) => unknown) => run(client) } }
})

import { openBoardSlotAfter, planBoardReorder, reorderDealsInStage } from "@/lib/server/services/deal/deal.repository"

/** Doskadagi ko'rinish: boardOrder o'sish, keyin bosqichga kirgan vaqt kamayish tartibida */
function visibleOrder(rows: Row[]): string {
  return [...rows]
    .sort((a, b) => a.boardOrder - b.boardOrder || b.stageChangedAt - a.stageChangedAt)
    .map((row) => row.id)
    .join("")
}

function reorder(rows: Row[], orderedIds: string[]): string {
  const orders = new Map(planBoardReorder(rows, orderedIds).map((row) => [row.id, row.boardOrder]))
  return visibleOrder(rows.map((row) => ({ ...row, boardOrder: orders.get(row.id) ?? row.boardOrder })))
}

const row = (id: string, boardOrder: number, stageChangedAt = 0): Row => ({ id, boardOrder, stageChangedAt })

describe("planBoardReorder", () => {
  it("faqat yuborilgan kartalar o'rin almashadi, ko'rinmaganlari joyida qoladi", () => {
    const column = [row("a", 0), row("b", 1), row("c", 2), row("d", 3), row("e", 4)]

    expect(reorder(column, ["e", "a", "c"])).toBe("ebadc")
    expect(planBoardReorder(column, ["a", "b", "c", "d", "e"])).toEqual([])
    // Ikki qo'shni karta almashsa, boshqa qatorlar yozilmaydi
    expect(planBoardReorder(column, ["a", "c", "b", "d", "e"])).toEqual([
      { id: "c", boardOrder: 1 },
      { id: "b", boardOrder: 2 },
    ])
  })

  it("bir xil raqamli kartalarni ham aynan so'ralgan tartibga qo'yadi", () => {
    const column = [row("a", 0, 3), row("b", 0, 2), row("c", 0, 1), row("d", 7)]

    expect(reorder(column, ["c", "a", "b"])).toBe("cabd")
  })
})

describe("reorderDealsInStage", () => {
  beforeEach(() => vi.clearAllMocks())

  it("boshqa bosqich kartasi aralashsa hech narsa yozmaydi", async () => {
    db.findMany.mockResolvedValue([{ id: "a", boardOrder: 0 }])

    await expect(reorderDealsInStage({ workspaceId: "ws", stageId: "s", orderedIds: ["a", "x"] })).rejects.toThrow(
      "deal_reorder_mismatch"
    )
    expect(db.executeRaw).not.toHaveBeenCalled()
  })

  it("o'zgargan qatorlarni bitta so'rovda, workspace va bosqich ichida yozadi", async () => {
    db.findMany.mockResolvedValue([{ id: "a", boardOrder: 0 }, { id: "b", boardOrder: 1 }])

    await expect(reorderDealsInStage({ workspaceId: "ws", stageId: "s", orderedIds: ["b", "a"] })).resolves.toBe(2)
    expect(db.executeRaw).toHaveBeenCalledOnce()
    const [, values, ...scope] = db.executeRaw.mock.calls[0]
    expect(JSON.parse(values)).toEqual([{ id: "b", boardOrder: 0 }, { id: "a", boardOrder: 1 }])
    expect(scope).toEqual(["ws", "s"])
  })
})

describe("openBoardSlotAfter", () => {
  beforeEach(() => vi.clearAllMocks())

  it("tashlangan joydan pastdagi kartalarni suradi va bo'sh joyni qaytaradi", async () => {
    const stageChangedAt = new Date("2026-12-01T00:00:00Z")
    db.findFirst.mockResolvedValue({ id: "b", boardOrder: 4, stageChangedAt })

    await expect(openBoardSlotAfter("ws", "s", "b")).resolves.toBe(5)
    expect(db.findFirst.mock.calls[0][0].where).toEqual({ id: "b", workspaceId: "ws", stageId: "s", deletedAt: null })
    expect(db.updateMany).toHaveBeenCalledWith({
      where: {
        workspaceId: "ws",
        stageId: "s",
        deletedAt: null,
        OR: [
          { boardOrder: { gt: 4 } },
          { boardOrder: 4, stageChangedAt: { lt: stageChangedAt } },
          { boardOrder: 4, stageChangedAt, id: { lt: "b" } },
        ],
      },
      data: { boardOrder: { increment: 1 } },
    })
  })

  it("karta ko'rsatilmasa yoki bu ustunda bo'lmasa ustun boshini beradi", async () => {
    db.findFirst.mockResolvedValue(null)

    await expect(openBoardSlotAfter("ws", "s", null)).resolves.toBe(0)
    await expect(openBoardSlotAfter("ws", "s", "boshqa")).resolves.toBe(0)
    expect(db.updateMany).not.toHaveBeenCalled()
  })
})
