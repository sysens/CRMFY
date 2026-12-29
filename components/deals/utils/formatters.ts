/**
 * Deal Detail Formatters
 * 
 * Format qilish uchun utility functions
 */

import { CENTS_TO_CURRENCY_DIVISOR, DEFAULT_CURRENCY, LOCALE_EN } from '../constants'
import { formatCurrencyValue, normalizeCurrencyForStorage } from '@/lib/currency'

/**
 * Format date to Uzbek locale
 * @param dateStr - ISO date string
 * @returns Formatted date string
 */
export function formatDate(dateStr: string | Date): string {
  return new Date(dateStr).toLocaleDateString(LOCALE_EN, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })
}

/**
 * Format currency value
 * @param cents - Value in cents
 * @param currency - Currency code (default: USD)
 * @returns Formatted currency string
 */
export function formatCurrency(cents: number, currency: string = DEFAULT_CURRENCY): string {
  return formatCurrencyValue(cents / CENTS_TO_CURRENCY_DIVISOR, currency || DEFAULT_CURRENCY, {
    locale: LOCALE_EN,
  })
}

/**
 * Valyuta bo'yicha summalarni (cents) birlashtirish. Valyuta kodlari normallashtiriladi
 * (masalan, "TR" -> "TRY"), shuning uchun turli manbalardagi kalitlar to'g'ri qo'shiladi.
 */
export function mergeCurrencyTotals(
  target: Record<string, number>,
  source: Record<string, number> | null | undefined
): Record<string, number> {
  if (!source) return target
  for (const [code, cents] of Object.entries(source)) {
    if (typeof cents !== 'number' || !Number.isFinite(cents)) continue
    const normalizedCode = normalizeCurrencyForStorage(code, DEFAULT_CURRENCY)
    target[normalizedCode] = (target[normalizedCode] ?? 0) + cents
  }
  return target
}

/**
 * Bitimlar qiymatini valyuta bo'yicha jamlash (cents)
 */
export function sumDealValuesByCurrency(
  deals: ReadonlyArray<{ valueCents?: number | null; currency?: string | null }>,
  target: Record<string, number> = {}
): Record<string, number> {
  for (const deal of deals) {
    const cents = deal.valueCents
    if (typeof cents !== 'number' || !Number.isFinite(cents) || cents === 0) continue
    const code = normalizeCurrencyForStorage(deal.currency, DEFAULT_CURRENCY)
    target[code] = (target[code] ?? 0) + cents
  }
  return target
}

const totalsAmountFormatter = new Intl.NumberFormat('uz-UZ', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
})

/**
 * Valyuta bo'yicha jami summalarni formatlash.
 * Masalan: "12 500 USD · 3 000 000 UZS". Bitta valyuta bo'lsa — bitta summa.
 * Summalar bo'lmasa — asosiy (workspace) valyutada 0 ko'rsatiladi.
 */
export function formatCurrencyTotals(
  totalsByCurrency: Record<string, number>,
  primaryCurrency: string | null | undefined = DEFAULT_CURRENCY
): string {
  const primary = normalizeCurrencyForStorage(primaryCurrency, DEFAULT_CURRENCY)
  const entries = Object.entries(totalsByCurrency).filter(
    ([, cents]) => typeof cents === 'number' && Number.isFinite(cents) && cents !== 0
  )

  if (entries.length === 0) {
    return `${totalsAmountFormatter.format(0)} ${primary}`
  }

  entries.sort(([codeA], [codeB]) => {
    if (codeA === primary) return -1
    if (codeB === primary) return 1
    return codeA.localeCompare(codeB)
  })

  return entries
    .map(([code, cents]) => `${totalsAmountFormatter.format(cents / CENTS_TO_CURRENCY_DIVISOR)} ${code}`)
    .join(' · ')
}

/**
 * Convert cents to currency value
 * @param cents - Value in cents
 * @returns Currency value as number
 */
export function centsToValue(cents: number): number {
  return cents / CENTS_TO_CURRENCY_DIVISOR
}

/**
 * Convert currency value to cents
 * @param value - Currency value
 * @returns Value in cents
 */
export function valueToCents(value: string | number): number {
  const numValue = typeof value === 'string' ? parseFloat(value) : value
  return Math.round((numValue || 0) * CENTS_TO_CURRENCY_DIVISOR)
}

/**
 * Forma inputidagi pul qiymatini butun cents ga o'tkazish (Math.round bilan, kasr cents yo'q).
 * Bo'sh qiymat — 0. Noto'g'ri yoki manfiy qiymat uchun null qaytaradi.
 */
export function parseMoneyInputToCents(value: string | null | undefined): number | null {
  const trimmed = (value ?? '').trim().replace(',', '.')
  if (!trimmed) return 0
  const amount = Number(trimmed)
  if (!Number.isFinite(amount) || amount < 0) return null
  const cents = Math.round(amount * CENTS_TO_CURRENCY_DIVISOR)
  return Number.isSafeInteger(cents) ? cents : null
}

/**
 * Get initials from name
 * @param name - Full name
 * @param fallback - Fallback character
 * @returns First character uppercase
 */
export function getInitials(name: string | null, fallback: string = 'C'): string {
  return (name || fallback).substring(0, 1).toUpperCase()
}

/**
 * Get filename from URL
 * @param url - File URL
 * @returns Filename
 */
export function getFilenameFromUrl(url: string): string {
  return url.split('/').pop() || url
}
