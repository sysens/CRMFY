/**
 * IANA timezone yordamchilari (Intl asosida, qo'shimcha kutubxonasiz).
 *
 * Server hisob-kitoblari (kun/oy chegaralari, kunlik bucket'lar) workspace
 * timezone'ida bajarilishi kerak — server lokal vaqti yoki brauzerning
 * qat'iy offset'i DST va turli mintaqalarda noto'g'ri natija beradi.
 *
 * Bu fayl sof funksiyalardan iborat (DB/Redis importi yo'q) — testlash oson.
 */

import { isValidTimeZone } from "@/lib/shared/workspace-modules"

export const FALLBACK_TIME_ZONE = "UTC"

export interface ZonedDateParts {
  year: number
  /** 1-12 */
  month: number
  day: number
  hour: number
  minute: number
  second: number
  /** 0 = Yakshanba ... 6 = Shanba */
  weekday: number
}

const WEEKDAY_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
}

export const UZ_MONTH_SHORT_LABELS = [
  "Yan",
  "Fev",
  "Mar",
  "Apr",
  "May",
  "Iyn",
  "Iyl",
  "Avg",
  "Sen",
  "Okt",
  "Noy",
  "Dek",
] as const

const formatterCache = new Map<string, Intl.DateTimeFormat>()

export function normalizeTimeZone(timeZone: string | null | undefined): string {
  return isValidTimeZone(timeZone) ? timeZone : FALLBACK_TIME_ZONE
}

function getFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = formatterCache.get(timeZone)
  if (cached) return cached

  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    weekday: "short",
  })
  formatterCache.set(timeZone, formatter)
  return formatter
}

export function getZonedParts(date: Date, timeZone: string): ZonedDateParts {
  const parts = getFormatter(normalizeTimeZone(timeZone)).formatToParts(date)
  const read = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? "0"

  const hour = Number(read("hour"))
  return {
    year: Number(read("year")),
    month: Number(read("month")),
    day: Number(read("day")),
    hour: hour === 24 ? 0 : hour,
    minute: Number(read("minute")),
    second: Number(read("second")),
    weekday: WEEKDAY_INDEX[read("weekday")] ?? 0,
  }
}

/** Berilgan lahzada timezone'ning UTC'dan farqi (ms). Masalan Asia/Tashkent → +5 soat. */
export function getTimeZoneOffsetMs(date: Date, timeZone: string): number {
  const parts = getZonedParts(date, timeZone)
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second)
  const truncated = Math.floor(date.getTime() / 1000) * 1000
  return asUtc - truncated
}

/** Timezone'dagi vaqt "YYYY-MM-DD HH:mm" ko'rinishida (CSV eksportlar uchun). */
export function formatZonedDateTime(date: Date, timeZone: string): string {
  return new Date(date.getTime() + getTimeZoneOffsetMs(date, timeZone)).toISOString().slice(0, 16).replace("T", " ")
}

/**
 * Timezone'dagi devor vaqtini (wall clock) UTC lahzaga o'giradi.
 * `day`/`month` chegaradan oshsa Date.UTC kabi keyingi oy/yilga o'tadi.
 */
export function zonedTimeToUtc(
  timeZone: string,
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0
): Date {
  const guess = Date.UTC(year, month - 1, day, hour, minute, second)
  const firstOffset = getTimeZoneOffsetMs(new Date(guess), timeZone)
  let result = guess - firstOffset
  const secondOffset = getTimeZoneOffsetMs(new Date(result), timeZone)
  if (secondOffset !== firstOffset) {
    result = guess - secondOffset
  }
  return new Date(result)
}

/** `date` tushgan mahalliy kunning boshlanishi (UTC lahza). */
export function startOfZonedDay(date: Date, timeZone: string): Date {
  const parts = getZonedParts(date, timeZone)
  return zonedTimeToUtc(timeZone, parts.year, parts.month, parts.day)
}

/** `date` tushgan mahalliy kundan `days` kun keyingi kunning boshlanishi. */
export function addZonedDays(date: Date, days: number, timeZone: string): Date {
  const parts = getZonedParts(date, timeZone)
  return zonedTimeToUtc(timeZone, parts.year, parts.month, parts.day + days)
}

/** Mahalliy oy boshlanishi; `monthOffset` bilan oldingi/keyingi oylar. */
export function startOfZonedMonth(date: Date, timeZone: string, monthOffset = 0): Date {
  const parts = getZonedParts(date, timeZone)
  return zonedTimeToUtc(timeZone, parts.year, parts.month + monthOffset, 1)
}

/** Mahalliy yil boshlanishi; `yearOffset` bilan oldingi/keyingi yillar. */
export function startOfZonedYear(date: Date, timeZone: string, yearOffset = 0): Date {
  const parts = getZonedParts(date, timeZone)
  return zonedTimeToUtc(timeZone, parts.year + yearOffset, 1, 1)
}

/** Mahalliy haftaning (dushanba) boshlanishi. */
export function startOfZonedWeek(date: Date, timeZone: string): Date {
  const parts = getZonedParts(date, timeZone)
  const daysSinceMonday = (parts.weekday + 6) % 7
  return zonedTimeToUtc(timeZone, parts.year, parts.month, parts.day - daysSinceMonday)
}

/** Mahalliy kun kaliti: `YYYY-MM-DD`. */
export function zonedDayKey(date: Date, timeZone: string): string {
  const parts = getZonedParts(date, timeZone)
  return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`
}

/** `YYYY-MM-DD` mahalliy sanani shu kunning boshlanishiga (UTC lahza) o'giradi. */
export function zonedDateKeyToUtc(value: string, timeZone: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim())
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const check = new Date(Date.UTC(year, month - 1, day))
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    return null
  }
  return zonedTimeToUtc(timeZone, year, month, day)
}

/**
 * Lahzaning mahalliy devor vaqti UTC ko'rinishida: UTC kun chegaralari bilan
 * saqlangan sanalar (savdo rejasi) bilan solishtirish uchun.
 */
export function toZonedWallClock(date: Date, timeZone: string): Date {
  return new Date(date.getTime() + getTimeZoneOffsetMs(date, timeZone))
}

/** UTC kun chegaralari bilan saqlangan sanalar oralig'i → shu mahalliy kunlarning haqiqiy lahzalari. */
export function storedDateRangeToUtc(
  startDate: Date,
  endDate: Date,
  timeZone: string
): { startDate: Date; endDate: Date } {
  const nextDay = zonedTimeToUtc(
    timeZone,
    endDate.getUTCFullYear(),
    endDate.getUTCMonth() + 1,
    endDate.getUTCDate() + 1
  )
  return {
    startDate: zonedTimeToUtc(timeZone, startDate.getUTCFullYear(), startDate.getUTCMonth() + 1, startDate.getUTCDate()),
    endDate: new Date(nextDay.getTime() - 1),
  }
}

/** O'zbekcha qisqa sana yorlig'i: "5 Okt". */
export function formatUzDayMonthLabel(date: Date, timeZone: string): string {
  const parts = getZonedParts(date, timeZone)
  return `${parts.day} ${UZ_MONTH_SHORT_LABELS[parts.month - 1] ?? ""}`.trim()
}
