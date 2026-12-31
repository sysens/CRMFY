import { SUPPORTED_CURRENCIES } from "@/lib/shared/workspace-modules"

export const DEFAULT_CURRENCY_CODE = "USD" as const

export type CurrencySelectOption = {
  value: string
  label: string
}

/**
 * "TR" is UI-facing alias for Turkish lira (legacy).
 * We store it as ISO code "TRY" in DB/API.
 */
export const CURRENCY_SELECT_OPTIONS: readonly CurrencySelectOption[] = SUPPORTED_CURRENCIES.map((code) =>
  code === "TRY" ? { value: "TR", label: "TRY" } : { value: code, label: code }
)

const SUPPORTED_CURRENCY_INPUTS = new Set<string>([...SUPPORTED_CURRENCIES, "TR"])

export function isSupportedCurrencyInput(currency: string | null | undefined): boolean {
  const normalized = currency?.trim().toUpperCase()
  if (!normalized) return false
  return SUPPORTED_CURRENCY_INPUTS.has(normalized)
}

export function normalizeCurrencyForStorage(
  currency: string | null | undefined,
  fallback: string = DEFAULT_CURRENCY_CODE
): string {
  const normalized = currency?.trim().toUpperCase()
  if (!normalized) return fallback
  return normalized === "TR" ? "TRY" : normalized
}

export function currencyToSelectValue(
  currency: string | null | undefined,
  fallback: string = DEFAULT_CURRENCY_CODE
): string {
  const normalized = normalizeCurrencyForStorage(currency, fallback)
  return normalized === "TRY" ? "TR" : normalized
}

export function toIntlCurrencyCode(
  currency: string | null | undefined,
  fallback: string = DEFAULT_CURRENCY_CODE
): string {
  const normalized = normalizeCurrencyForStorage(currency, fallback)
  try {
    new Intl.NumberFormat("en-US", { style: "currency", currency: normalized })
    return normalized
  } catch {
    return fallback
  }
}

type CurrencyFormatOptions = {
  locale?: string
  minimumFractionDigits?: number
  maximumFractionDigits?: number
}

/** "1 500 000": Chrome'da uz-UZ yo'q, u "1,500,000" yozadi. ru-RU esa hamma joyda uz-UZ bilan bir xil ajratadi. */
export const UZ_NUMBER_LOCALE = "ru-RU"

/** Qisqartma so'zlar ru-RU da kirillcha: "1,5 млн" → "1,5 mln" */
const UZ_COMPACT_UNITS: Readonly<Record<string, string>> = { "тыс.": "ming", "млн": "mln", "млрд": "mlrd", "трлн": "trln" }

/** So'm hamma sahifada bir xil yoziladi: "1 500 000 so'm" */
export function formatUzs(amount: number, options: Intl.NumberFormatOptions = {}): string {
  const parts = new Intl.NumberFormat(UZ_NUMBER_LOCALE, options).formatToParts(amount)
  return `${parts.map(({ value }) => UZ_COMPACT_UNITS[value] ?? value).join("")} so'm`
}

export function formatCurrencyValue(
  amount: number,
  currency: string | null | undefined,
  options: CurrencyFormatOptions = {}
): string {
  const {
    locale = "uz-UZ",
    minimumFractionDigits,
    maximumFractionDigits,
  } = options

  const intlCurrency = toIntlCurrencyCode(currency, DEFAULT_CURRENCY_CODE)
  if (intlCurrency === "UZS") {
    return formatUzs(amount, { minimumFractionDigits, maximumFractionDigits: maximumFractionDigits ?? 2 })
  }

  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: intlCurrency,
    // uz-UZ dollarni "US$" deb yozadi, dasturning qolgan joylarida esa "$"
    currencyDisplay: intlCurrency === "USD" ? "narrowSymbol" : "symbol",
    minimumFractionDigits,
    maximumFractionDigits,
  }).format(amount)
}

/**
 * Qo'lda yozilgan sonni Number() o'qiydigan ko'rinishga keltiradi.
 * Bo'shliq va "1,500,000" ko'rinishidagi vergullar minglik ajratgich, "12,5" dagi vergul esa kasr belgisi.
 */
export function normalizeNumberInput(value: string): string {
  const compact = value.replace(/\s/g, '')
  return /^-?[1-9]\d{0,2}(,\d{3})+(\.\d*)?$/.test(compact) ? compact.replace(/,/g, '') : compact.replace(',', '.')
}

/**
 * Forma inputidagi pul qiymatini butun cents ga o'tkazish (Math.round bilan, kasr cents yo'q).
 * Bo'sh qiymat — 0. Noto'g'ri yoki manfiy qiymat uchun null qaytaradi.
 */
export function parseMoneyInputToCents(value: string | null | undefined): number | null {
  const normalized = normalizeNumberInput(value ?? '')
  if (!normalized) return 0
  // Kasr qismi 2 xonadan oshsa ("1.500") minglikmi yoki kasrmi aniq emas — taxmin qilmasdan rad etamiz
  if (!/^(\d+(\.\d{0,2})?|\.\d{1,2})$/.test(normalized)) return null
  const cents = Math.round(Number(normalized) * 100)
  return Number.isSafeInteger(cents) ? cents : null
}
