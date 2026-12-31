import { describe, expect, it } from 'vitest'
import {
  formatCurrencyTotals,
  mergeCurrencyTotals,
  parseMoneyInputToCents,
  sumDealValuesByCurrency,
} from './formatters'

const normalizeSpaces = (value: string) => value.replace(/[  ]/g, ' ')

describe('parseMoneyInputToCents', () => {
  it('converts decimal input to integer cents with rounding', () => {
    expect(parseMoneyInputToCents('12.34')).toBe(1234)
    expect(parseMoneyInputToCents('0.29')).toBe(29)
    expect(parseMoneyInputToCents('1.10')).toBe(110)
    expect(parseMoneyInputToCents('2,5')).toBe(250)
    expect(Number.isInteger(parseMoneyInputToCents('19.99'))).toBe(true)
  })

  it('reads spaces and grouped commas as thousand separators', () => {
    expect(parseMoneyInputToCents('1 500 000')).toBe(150000000)
    expect(parseMoneyInputToCents('1\u00a0500\u00a0000,5')).toBe(150000050)
    expect(parseMoneyInputToCents('1,500,000')).toBe(150000000)
    expect(parseMoneyInputToCents('1,500')).toBe(150000)
    expect(parseMoneyInputToCents('1,500.25')).toBe(150025)
    expect(parseMoneyInputToCents('1500,50')).toBe(150050)
  })

  it('treats empty input as zero', () => {
    expect(parseMoneyInputToCents('')).toBe(0)
    expect(parseMoneyInputToCents('   ')).toBe(0)
    expect(parseMoneyInputToCents(undefined)).toBe(0)
  })

  it('rejects negative and invalid amounts', () => {
    expect(parseMoneyInputToCents('-1')).toBeNull()
    expect(parseMoneyInputToCents('abc')).toBeNull()
    expect(parseMoneyInputToCents('12abc')).toBeNull()
    expect(parseMoneyInputToCents('1.500')).toBeNull()
    expect(parseMoneyInputToCents('1.500.000')).toBeNull()
  })
})

describe('currency totals', () => {
  it('sums loaded deals per currency without mixing currencies', () => {
    const totals = sumDealValuesByCurrency([
      { valueCents: 1000, currency: 'USD' },
      { valueCents: 500, currency: 'usd' },
      { valueCents: 300000, currency: 'UZS' },
      { valueCents: 0, currency: 'EUR' },
    ])
    expect(totals).toEqual({ USD: 1500, UZS: 300000 })
  })

  it('merges server totals and normalizes legacy currency codes', () => {
    const totals = mergeCurrencyTotals({ TRY: 100 }, { TR: 50, USD: 10 })
    expect(totals).toEqual({ TRY: 150, USD: 10 })
  })

  it('formats per-currency totals with the primary currency first', () => {
    const formatted = normalizeSpaces(
      formatCurrencyTotals({ UZS: 300000000, USD: 1250000 }, 'USD')
    )
    expect(formatted).toBe("12 500 USD · 3 000 000 so'm")
  })

  it('formats a single total when only one currency is present', () => {
    expect(normalizeSpaces(formatCurrencyTotals({ UZS: 150000 }, 'USD'))).toBe("1 500 so'm")
  })

  it('falls back to zero in the workspace default currency', () => {
    expect(formatCurrencyTotals({}, 'UZS')).toBe("0 so'm")
    expect(formatCurrencyTotals({ USD: 0 }, null)).toBe('0 USD')
  })
})
