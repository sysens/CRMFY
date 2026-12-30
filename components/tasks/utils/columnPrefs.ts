/**
 * Kunlik ko'rinish ustunlarining nomi, rangi va tartibi — custom bosqichlar kabi shu brauzerda saqlanadi
 */

import type { TaskColumn } from '../types'

const STORAGE_KEY = 'crmfy:tasks:column-prefs:v1'

/** Massivdagi o'rni — ustunning tartibi */
interface ColumnPref {
  id: string
  title?: string
  color?: string
}

function readColumnPrefs(): ColumnPref[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]') as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.flatMap((item: Partial<Record<keyof ColumnPref, unknown>> | null) =>
      typeof item?.id === 'string'
        ? [{
            id: item.id,
            title: typeof item.title === 'string' && item.title ? item.title : undefined,
            color: typeof item.color === 'string' && item.color.startsWith('#') ? item.color : undefined,
          }]
        : []
    )
  } catch {
    return []
  }
}

export function saveColumnPrefs(columns: TaskColumn[]): void {
  const prefs: ColumnPref[] = columns.map(({ id, title, accentColor }) => ({
    id,
    // Custom bosqich nomi bosqichlar ro'yxatida saqlanadi (useTaskCustomStages)
    title: id.startsWith('date-') ? undefined : title,
    color: accentColor.startsWith('#') ? accentColor : undefined,
  }))
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs))
}

export function applyColumnPrefs(columns: TaskColumn[]): TaskColumn[] {
  const prefs = readColumnPrefs()
  const position = (id: string) => {
    const index = prefs.findIndex((pref) => pref.id === id)
    // Tartib saqlangandan keyin qo'shilgan ustunlar oxirida turadi
    return index < 0 ? prefs.length : index
  }

  return columns
    .map((column) => {
      const pref = prefs.find((item) => item.id === column.id)
      return {
        ...column,
        title: pref?.title ?? column.title,
        ...(pref?.color ? { accentColor: pref.color, headerTextColor: pref.color } : {}),
      }
    })
    .sort((a, b) => position(a.id) - position(b.id))
}
