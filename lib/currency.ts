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

  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: intlCurrency,
    minimumFractionDigits,
    maximumFractionDigits,
  }).format(amount)
}
