/**
 * Analitika endpointlari uchun sana oralig'ini (from/to) tekshirish va
 * standart davrni aniqlash.
 *
 * - `YYYY-MM-DD` ko'rinishidagi sana workspace timezone'ida talqin qilinadi:
 *   `from` → kun boshi, `to` → kun oxiri (shu kun ham kiradi).
 * - To'liq ISO sana-vaqt qiymatlari aynan berilgan lahza sifatida olinadi.
 * - Noto'g'ri format yoki `from > to` bo'lsa — o'zbekcha xato matni qaytadi.
 */

import { addZonedDays, startOfZonedMonth, zonedDateKeyToUtc } from "./time-zone"

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

/** Standart davr: joriy oy bilan birga so'nggi 12 oy. */
const DEFAULT_RANGE_MONTHS = 12

export const ANALYTICS_RANGE_ERRORS = {
  invalidFrom: "Boshlanish sanasi noto'g'ri formatda",
  invalidTo: "Tugash sanasi noto'g'ri formatda",
  invertedRange: "Boshlanish sanasi tugash sanasidan keyin bo'lishi mumkin emas",
} as const

export interface AnalyticsDateRange {
  from?: Date
  to?: Date
}

export type AnalyticsDateRangeResult =
  | { ok: true; range: AnalyticsDateRange }
  | { ok: false; error: string }

function parseBoundary(
  value: string | null | undefined,
  boundary: "from" | "to",
  timeZone: string
): Date | null | undefined {
  const trimmed = value?.trim()
  if (!trimmed) return undefined

  if (DATE_ONLY_PATTERN.test(trimmed)) {
    const dayStart = zonedDateKeyToUtc(trimmed, timeZone)
    if (!dayStart) return null
    if (boundary === "from") return dayStart
    // Kun oxiri: keyingi mahalliy kun boshidan 1 ms oldin.
    return new Date(addZonedDays(dayStart, 1, timeZone).getTime() - 1)
  }

  const timestamp = Date.parse(trimmed)
  if (Number.isNaN(timestamp)) return null
  return new Date(timestamp)
}

export function parseAnalyticsDateRange(input: {
  from?: string | null
  to?: string | null
  timeZone: string
}): AnalyticsDateRangeResult {
  const from = parseBoundary(input.from, "from", input.timeZone)
  if (from === null) {
    return { ok: false, error: ANALYTICS_RANGE_ERRORS.invalidFrom }
  }

  const to = parseBoundary(input.to, "to", input.timeZone)
  if (to === null) {
    return { ok: false, error: ANALYTICS_RANGE_ERRORS.invalidTo }
  }

  if (from && to && from.getTime() > to.getTime()) {
    return { ok: false, error: ANALYTICS_RANGE_ERRORS.invertedRange }
  }

  return { ok: true, range: { from, to } }
}

/**
 * Boshlanish sanasi berilmagan bo'lsa — `to` (yoki hozirgi vaqt) oyidan
 * 11 oy oldingi oy boshlanishi (workspace timezone'ida). `to` ixtiyoriy
 * qoladi: berilmasa yuqori chegara qo'yilmaydi ("hozirgacha").
 *
 * Oy boshlanishi barqaror bo'lgani uchun kesh kalitlari ham barqaror qoladi.
 */
export function resolveAnalyticsPeriod(
  range: AnalyticsDateRange,
  timeZone: string,
  now: Date = new Date()
): { from: Date; to?: Date } {
  const anchor = range.to ?? now
  return {
    from: range.from ?? startOfZonedMonth(anchor, timeZone, -(DEFAULT_RANGE_MONTHS - 1)),
    to: range.to,
  }
}
