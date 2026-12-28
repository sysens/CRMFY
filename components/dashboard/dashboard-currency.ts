'use client'

import { useWorkspaceSettings } from '@/lib/client/hooks/use-workspace-settings'
import { DEFAULT_CURRENCY_CODE, toIntlCurrencyCode } from '@/lib/currency'

/**
 * Dashboard pul summalari valyutasi: server javobidagi `currency` (summalar shu
 * valyutada hisoblangan), bo'lmasa workspace asosiy valyutasi.
 */
export function useDashboardCurrency(responseCurrency?: string | null): string {
  const { settings } = useWorkspaceSettings()
  return toIntlCurrencyCode(responseCurrency || settings?.defaultCurrency || DEFAULT_CURRENCY_CODE)
}

/** Tiyin/sentdagi summani valyuta bilan formatlaydi (UZS — "so'm") */
export function formatMoneyFromCents(
  cents: number,
  currency: string,
  options: { compact?: boolean } = {}
): string {
  const value = (Number.isFinite(cents) ? cents : 0) / 100
  const code = toIntlCurrencyCode(currency)

  if (code === 'UZS') {
    const formatted = new Intl.NumberFormat('uz-UZ', {
      maximumFractionDigits: options.compact ? 1 : 0,
      ...(options.compact ? { notation: 'compact' as const } : {}),
    }).format(value)
    return `${formatted} so'm`
  }

  return new Intl.NumberFormat('en-US', {
    currency: code,
    maximumFractionDigits: options.compact ? 1 : 0,
    style: 'currency',
    ...(options.compact ? { notation: 'compact' as const } : {}),
  }).format(value)
}

/** Boshqa valyutadagi bitimlar summaga qo'shilmagani haqida qisqa izoh */
export function formatOtherCurrencyNote(count: number | undefined): string | null {
  if (!count || count <= 0) return null
  return `Boshqa valyutadagi ${count} ta bitim summaga qo'shilmagan`
}
