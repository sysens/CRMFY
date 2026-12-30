/**
 * Chrome'da o'zbekcha oy va hafta kuni nomlari yo'q: toLocaleDateString('uz-UZ', { month: 'short' })
 * "M12 29" chiqaradi. Shuning uchun nomlar shu yerda, sana qismlari Intl'dan (timeZone bilan) olinadi.
 *
 * Client va server uchun umumiy — server-only import qilmang.
 */

export const UZ_MONTHS_SHORT = ["yan", "fev", "mar", "apr", "may", "iyn", "iyl", "avg", "sen", "okt", "noy", "dek"] as const

const UZ_MONTHS_LONG = [
  "yanvar",
  "fevral",
  "mart",
  "aprel",
  "may",
  "iyun",
  "iyul",
  "avgust",
  "sentabr",
  "oktabr",
  "noyabr",
  "dekabr",
] as const

const UZ_WEEKDAYS_SHORT: Readonly<Record<string, string>> = {
  Mon: "dush",
  Tue: "sesh",
  Wed: "chor",
  Thu: "pay",
  Fri: "jum",
  Sat: "shan",
  Sun: "yak",
}

interface UzDateOptions {
  month?: "short" | "long"
  time?: boolean
  timeZone?: string
  weekday?: boolean
  year?: boolean
}

/** "29-dek" · year: "29-dek, 2026" · time: "29-dek, 14:05" · weekday: "sesh, 29-dek". Yaroqsiz sana — "—" */
export function formatUzDate(
  value: Date | string | number,
  { month = "short", time = false, timeZone, weekday = false, year = false }: UzDateOptions = {}
): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "—"

  const parts: Partial<Record<Intl.DateTimeFormatPartTypes, string>> = {}
  const formatter = new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    hour: "2-digit",
    hourCycle: "h23",
    minute: "2-digit",
    month: "numeric",
    timeZone,
    weekday: "short",
    year: "numeric",
  })
  for (const part of formatter.formatToParts(date)) parts[part.type] = part.value

  const monthNames = month === "long" ? UZ_MONTHS_LONG : UZ_MONTHS_SHORT
  return [
    weekday && UZ_WEEKDAYS_SHORT[parts.weekday ?? ""],
    `${parts.day}-${monthNames[Number(parts.month) - 1]}`,
    year && parts.year,
    time && `${parts.hour}:${parts.minute}`,
  ]
    .filter(Boolean)
    .join(", ")
}
