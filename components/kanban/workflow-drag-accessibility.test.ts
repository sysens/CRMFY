import { describe, expect, it } from "vitest"

import { workflowColumnSortableId } from "@/components/kanban/SortableWorkflowKanbanColumn"
import { buildDragAccessibility } from "@/components/kanban/workflow-drag-accessibility"

const { announcements } = buildDragAccessibility([
  { id: "new", title: "Yangi", cards: [{ id: "deal-1", title: "Shartnoma" }] },
  { id: "won", title: "Yutilgan", cards: [{ id: "deal-2", title: "Kurs" }] },
])

type DragEnd = Parameters<typeof announcements.onDragEnd>[0]
const event = (active: string, over?: string) =>
  ({ active: { id: active }, over: over ? { id: over } : null }) as unknown as DragEnd

describe("buildDragAccessibility", () => {
  it("names the card and the column instead of internal ids", () => {
    expect(announcements.onDragStart(event("deal-1"))).toBe(`"Shartnoma" kartasi ko'tarildi.`)
    expect(announcements.onDragOver(event("deal-1", "deal-2"))).toBe(`"Shartnoma" kartasi "Yutilgan" ustuni ustida.`)
    expect(announcements.onDragEnd(event("deal-1", workflowColumnSortableId("won")))).toBe(
      `"Shartnoma" kartasi "Yutilgan" ustuniga qo'yildi.`
    )
    expect(announcements.onDragEnd(event("deal-1"))).toBe(`"Shartnoma" kartasi o'z joyida qoldi.`)
  })

  it("announces a moved column", () => {
    const [first, last] = ["new", "won"].map(workflowColumnSortableId)
    expect(announcements.onDragEnd(event(first, last))).toBe(`"Yangi" ustuni "Yutilgan" ustuni o'rniga qo'yildi.`)
    expect(announcements.onDragEnd(event(first, first))).toBe(`"Yangi" ustuni o'z joyida qoldi.`)
  })
})
