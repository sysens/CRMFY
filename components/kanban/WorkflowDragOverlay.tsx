"use client"

import { DragOverlay } from "@dnd-kit/core"
import type { ComponentProps } from "react"
import { createPortal } from "react-dom"

/**
 * Taxtalar `backdrop-filter` li o'ram ichida turadi, u esa `position: fixed` ni o'ziga bog'lab oladi:
 * portalsiz sudralayotgan karta kursordan sidebar va sarlavha o'lchamicha siljib qoladi.
 */
export function WorkflowDragOverlay(props: ComponentProps<typeof DragOverlay>) {
  if (typeof document === "undefined") return null
  return createPortal(<DragOverlay {...props} />, document.body)
}
