import type { Announcements, ScreenReaderInstructions } from "@dnd-kit/core"

import { getWorkflowColumnId } from "@/components/kanban/SortableWorkflowKanbanColumn"

interface DragColumn {
  id: string
  title: string
  cards: Array<{ id: string; title: string }>
}

/** Ekran o'quvchisi uchun: dnd-kit matni inglizcha va ichki ID'larni o'qiydi */
export function buildDragAccessibility(columns: DragColumn[]): {
  announcements: Announcements
  screenReaderInstructions: ScreenReaderInstructions
} {
  const findColumn = (id: string | number | undefined) => {
    const target = String(id)
    const columnId = getWorkflowColumnId(target) ?? target
    return columns.find((column) => column.id === columnId || column.cards.some((card) => card.id === target))
  }
  const itemName = (id: string | number) => {
    const column = findColumn(id)
    const card = column?.cards.find((item) => item.id === id)
    return card ? `"${card.title}" kartasi` : `"${column?.title ?? ""}" ustuni`
  }

  return {
    announcements: {
      onDragStart: ({ active }) => `${itemName(active.id)} ko'tarildi.`,
      onDragOver: ({ active, over }) => {
        const column = findColumn(over?.id)
        return column && `${itemName(active.id)} "${column.title}" ustuni ustida.`
      },
      onDragEnd: ({ active, over }) => {
        const column = findColumn(over?.id)
        const isColumnDrag = getWorkflowColumnId(String(active.id)) !== null
        if (!column || (isColumnDrag && active.id === over?.id)) return `${itemName(active.id)} o'z joyida qoldi.`
        return `${itemName(active.id)} "${column.title}" ${isColumnDrag ? "ustuni o'rniga" : "ustuniga"} qo'yildi.`
      },
      onDragCancel: ({ active }) => `Ko'chirish bekor qilindi. ${itemName(active.id)} o'z joyida qoldi.`,
    },
    screenReaderInstructions: {
      draggable:
        "Ko'tarish uchun probel tugmasini bosing, strelkalar bilan suring. Qo'yish uchun yana probelni, bekor qilish uchun Escape'ni bosing.",
    },
  }
}
