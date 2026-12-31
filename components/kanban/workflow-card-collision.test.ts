import { describe, expect, it } from "vitest"

import {
  workflowCardCollisionDetection,
  workflowColumnSortableId,
} from "@/components/kanban/SortableWorkflowKanbanColumn"

type Args = Parameters<typeof workflowCardCollisionDetection>[0]

const box = (left: number, top: number, width: number, height: number) => ({
  left,
  top,
  width,
  height,
  right: left + width,
  bottom: top + height,
})

// Ikki ustun orasida 12px oraliq: 300..312
const [left, right] = ["LEFT", "RIGHT"].map(workflowColumnSortableId)
const columns = { [left]: box(0, 0, 300, 800), [right]: box(312, 0, 300, 800) }

function target(cards: Record<string, ReturnType<typeof box>>, pointer: { x: number; y: number } | null) {
  const rects = new Map(Object.entries({ ...columns, ...cards }))
  const args = {
    active: { id: "dragged" },
    collisionRect: box(160, 90, 280, 100),
    droppableContainers: [...rects.keys()].map((id) => ({ id })),
    droppableRects: rects,
    pointerCoordinates: pointer,
  } as unknown as Args
  const over = String(workflowCardCollisionDetection(args)[0]!.id)
  const rect = rects.get(over)!
  return rect.left < columns[right].left ? left : right
}

describe("workflowCardCollisionDetection", () => {
  // Sudralayotgan karta hali eski ustunda va qo'shni ustunga ko'chirilgandan keyin
  const before = { dragged: box(322, 90, 280, 100), "left-1": box(10, 90, 280, 100), "right-1": box(322, 200, 280, 100) }
  const after = { dragged: box(10, 90, 280, 100), "left-1": box(10, 200, 280, 100), "right-1": box(322, 90, 280, 100) }

  it.each([
    [303, left],
    [309, right],
  ])("keeps the column nearest to the pointer in the gap (x=%i) before and after the card moves", (x, column) => {
    expect(target(before, { x, y: 120 })).toBe(column)
    expect(target(after, { x, y: 120 })).toBe(column)
    // Yaqin ustunda karta yo'q: qo'shni ustundagi karta nishon bo'lmaydi
    expect(target({ other: column === left ? before.dragged : before["left-1"] }, { x, y: 120 })).toBe(column)
  })

  it("falls back to the closest target when there is no pointer (keyboard)", () => {
    expect(target({ "right-1": box(160, 90, 280, 100) }, null)).toBe(left)
  })
})
