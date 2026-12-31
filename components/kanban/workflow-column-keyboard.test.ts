import { describe, expect, it } from "vitest"

import {
  workflowColumnKeyboardCoordinates,
  workflowColumnSortableId,
} from "@/components/kanban/SortableWorkflowKanbanColumn"

const [first, collapsed, last] = ["NEW", "COLLAPSED", "DONE"].map(workflowColumnSortableId)
const rects = new Map<string, { left: number; width: number }>([
  [last, { left: 400, width: 300 }],
  [first, { left: 0, width: 300 }],
  [collapsed, { left: 320, width: 60 }],
  ["card-1", { left: 10, width: 200 }],
])

function press(code: string, over: string) {
  return workflowColumnKeyboardCoordinates(
    { code, preventDefault: () => {} } as KeyboardEvent,
    {
      active: "card-1",
      currentCoordinates: { x: 10, y: 50 },
      context: {
        collisionRect: { left: 10, width: 200 },
        droppableContainers: { getEnabled: () => [...rects.keys()].map((id) => ({ id })) },
        droppableRects: rects,
        over: { id: over },
      },
    } as unknown as Parameters<typeof workflowColumnKeyboardCoordinates>[1]
  )
}

describe("workflowColumnKeyboardCoordinates", () => {
  it("moves the card one column at a time, whatever the column order in the registry", () => {
    expect(press("ArrowRight", first)).toEqual({ x: 250, y: 50 })
    expect(press("ArrowRight", collapsed)).toEqual({ x: 450, y: 50 })
    expect(press("ArrowLeft", last)).toEqual({ x: 250, y: 50 })
  })

  it("stays where it is past the last column and on other keys", () => {
    expect(press("ArrowRight", last)).toBeUndefined()
    expect(press("ArrowLeft", first)).toBeUndefined()
    expect(press("ArrowDown", first)).toBeUndefined()
  })
})
