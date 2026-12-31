export const SCRIPT_START_MISSING_MESSAGE =
  "E'lon qilish uchun boshlang'ich qadam kerak: bitta qadamda \"Oldingi qadam\"ni \"Boshlanish\" qiling"

interface ScriptStep {
  id?: string
  parentId?: string | null
  order: number
}

/**
 * Inbox skriptni shu qadamdan ochadi (yo'q bo'lsa — null).
 * Oldingisi o'chirilgan qadam ham boshlanish hisoblanadi: eski skriptlar bo'sh ochilmasin.
 */
export function findScriptStart<T extends ScriptStep>(steps: readonly T[]): T | null {
  const ids = new Set(steps.map((step) => step.id))
  const roots = steps.filter((step) => !step.parentId || !ids.has(step.parentId))
  return roots.sort((a, b) => a.order - b.order)[0] ?? null
}
