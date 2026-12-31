import type { Announcements, ScreenReaderInstructions, UniqueIdentifier } from '@dnd-kit/core'

import type { DashboardWidgetConfig } from './types'

/** Ekran o'quvchisi uchun: dnd-kit matni inglizcha va vidjetning ichki ID'sini o'qiydi */
export function buildWidgetDragAccessibility(widgets: DashboardWidgetConfig[]): {
  announcements: Announcements
  screenReaderInstructions: ScreenReaderInstructions
} {
  const name = (id: UniqueIdentifier) => `"${widgets.find((widget) => widget.id === id)?.label ?? ''}" vidjeti`

  return {
    announcements: {
      onDragStart: ({ active }) => `${name(active.id)} ko'tarildi.`,
      onDragOver: ({ active, over }) => (over && over.id !== active.id ? `${name(active.id)} ${name(over.id)} ustida.` : undefined),
      onDragEnd: ({ active, over }) =>
        over && over.id !== active.id
          ? `${name(active.id)} ${name(over.id)} o'rniga qo'yildi.`
          : `${name(active.id)} o'z joyida qoldi.`,
      onDragCancel: ({ active }) => `Ko'chirish bekor qilindi. ${name(active.id)} o'z joyida qoldi.`,
    },
    screenReaderInstructions: {
      draggable:
        "Ko'tarish uchun probel tugmasini bosing, strelkalar bilan suring. Qo'yish uchun yana probelni, bekor qilish uchun Escape'ni bosing.",
    },
  }
}
