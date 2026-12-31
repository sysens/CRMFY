import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  CURRENCY_OPTIONS,
  FALLBACK_TIME_ZONES,
  detectBrowserTimeZone,
  filterTimeZones,
  getSupportedTimeZones,
  suggestCurrencyForTimeZone,
} from '../localization-options'
import { SUPPORTED_CURRENCIES } from '@/lib/shared/workspace-modules'

describe('localization-options', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('getSupportedTimeZones UTC ni doim o\'z ichiga oladi', () => {
    const timeZones = getSupportedTimeZones()
    expect(timeZones).toContain('UTC')
    expect(timeZones.length).toBeGreaterThan(1)
  })

  it('Intl.supportedValuesOf xato bersa fallback ro\'yxatni qaytaradi', () => {
    const intl = Intl as unknown as { supportedValuesOf?: (key: string) => string[] }
    const original = intl.supportedValuesOf
    intl.supportedValuesOf = () => {
      throw new Error('not supported')
    }
    try {
      expect(getSupportedTimeZones()).toEqual([...FALLBACK_TIME_ZONES])
    } finally {
      intl.supportedValuesOf = original
    }
  })

  it('detectBrowserTimeZone noto\'g\'ri qiymatda UTC qaytaradi', () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      timeZone: 'Not/AZone',
    } as Intl.ResolvedDateTimeFormatOptions)
    expect(detectBrowserTimeZone()).toBe('UTC')
  })

  it('detectBrowserTimeZone to\'g\'ri timezone ni qaytaradi', () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      timeZone: 'Asia/Tashkent',
    } as Intl.ResolvedDateTimeFormatOptions)
    expect(detectBrowserTimeZone()).toBe('Asia/Tashkent')
  })

  it('suggestCurrencyForTimeZone Toshkent uchun UZS, noma\'lum uchun USD', () => {
    expect(suggestCurrencyForTimeZone('Asia/Tashkent')).toBe('UZS')
    expect(suggestCurrencyForTimeZone('Europe/Istanbul')).toBe('TRY')
    expect(suggestCurrencyForTimeZone('America/Chicago')).toBe('USD')
    expect(suggestCurrencyForTimeZone(null)).toBe('USD')
  })

  it('taklif qilinadigan valyutalar qo\'llab-quvvatlanadi', () => {
    for (const timeZone of FALLBACK_TIME_ZONES) {
      expect(SUPPORTED_CURRENCIES).toContain(suggestCurrencyForTimeZone(timeZone))
    }
    expect(CURRENCY_OPTIONS.map((option) => option.value)).toEqual([...SUPPORTED_CURRENCIES])
  })

  it('filterTimeZones registrga sezgir emas va bo\'sh joyni _ deb qabul qiladi', () => {
    const list = ['UTC', 'Asia/Tashkent', 'America/New_York', 'Europe/London']
    expect(filterTimeZones(list, '')).toEqual(list)
    expect(filterTimeZones(list, 'tash')).toEqual(['Asia/Tashkent'])
    expect(filterTimeZones(list, 'new york')).toEqual(['America/New_York'])
    expect(filterTimeZones(list, 'zzz')).toEqual([])
    expect(filterTimeZones(list, 'Toshkent')).toEqual(['Asia/Tashkent'])
  })
})
