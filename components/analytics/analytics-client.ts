import { DEFAULT_CURRENCY_CODE, formatCurrencyValue, formatUzs, toIntlCurrencyCode } from "@/lib/currency"

/** Analitika widgetlari uchun umumiy fetch xatosi (HTTP status bilan). */
export class AnalyticsFetchError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
    this.name = "AnalyticsFetchError"
  }
}

export function isAnalyticsFetchError(error: unknown): error is AnalyticsFetchError {
  return error instanceof AnalyticsFetchError
}

/**
 * JSON so'rovi: `response.ok` bo'lmasa xato tashlanadi (SWR `error` holatiga
 * tushadi) — 403/500 javobi butun sahifani yiqitmaydi.
 */
export async function fetchAnalyticsJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { credentials: "include" })
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { error?: unknown } | null
    const message =
      typeof payload?.error === "string" && payload.error.trim().length > 0
        ? payload.error
        : "Ma'lumotni yuklab bo'lmadi"
    throw new AnalyticsFetchError(message, response.status)
  }
  return (await response.json()) as T
}

/**
 * Pul summasini ko'rsatish. Server summalarni `currency` (workspace asosiy
 * valyutasi) bo'yicha jamlaydi — formatlash ham shu valyutada.
 */
export function formatAnalyticsMoney(
  value: number,
  currency: string | null | undefined,
  options: { compact?: boolean } = {}
): string {
  const safeValue = Number.isFinite(value) ? value : 0
  const resolvedCurrency = currency || DEFAULT_CURRENCY_CODE

  if (options.compact) {
    try {
      if (resolvedCurrency === "UZS") return formatUzs(safeValue, { notation: "compact", maximumFractionDigits: 1 })
      return new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: toIntlCurrencyCode(resolvedCurrency),
        notation: "compact",
        maximumFractionDigits: 1,
      }).format(safeValue)
    } catch {
      // Eski brauzerlarda compact notation bo'lmasa — oddiy formatga qaytamiz.
    }
  }

  return formatCurrencyValue(safeValue, resolvedCurrency, {
    locale: "en-US",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })
}

export function otherCurrencyNote(count: number | null | undefined): string | null {
  if (!count || count <= 0) return null
  return `Boshqa valyutadagi bitimlar summaga qo'shilmagan (${count} ta)`
}
