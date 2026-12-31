import type { Active, Over } from "@dnd-kit/core"
import { expect, it } from "vitest"

import { buildWidgetDragAccessibility } from "../widget-drag-accessibility"

it("names the widgets instead of their internal ids", () => {
  const { announcements } = buildWidgetDragAccessibility([
    { id: "top_deals", label: "Eng yaxshi bitimlar", visible: true },
    { id: "task_calendar", label: "Vazifalar kalendari", visible: true },
  ])
  const active = { id: "top_deals" } as Active
  const over = (id: string) => ({ id }) as Over

  expect(announcements.onDragEnd({ active, over: over("task_calendar") })).toBe(
    `"Eng yaxshi bitimlar" vidjeti "Vazifalar kalendari" vidjeti o'rniga qo'yildi.`
  )
  expect(announcements.onDragEnd({ active, over: over("top_deals") })).toBe(`"Eng yaxshi bitimlar" vidjeti o'z joyida qoldi.`)
})
