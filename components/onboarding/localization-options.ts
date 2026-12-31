import {
  SUPPORTED_CURRENCIES,
  isValidTimeZone,
  type SupportedCurrency,
  type SupportedLocale,
} from '@/lib/shared/workspace-modules'

/** `Intl.supportedValuesOf` mavjud bo'lmagan muhitlar uchun minimal ro'yxat */
export const FALLBACK_TIME_ZONES = [
  'UTC',
  'Asia/Tashkent',
  'Europe/Istanbul',
  'Europe/Moscow',
  'Asia/Almaty',
  'Asia/Dubai',
  'Europe/London',
  'America/New_York',
] as const

export const DEFAULT_TIME_ZONE = 'UTC'

type IntlWithSupportedValues = {
  supportedValuesOf?: (key: string) => string[]
}

/** Brauzer qo'llab-quvvatlaydigan barcha IANA timezone'lar (UTC doim birinchi). */
export function getSupportedTimeZones(): string[] {
  try {
    const values = (Intl as unknown as IntlWithSupportedValues).supportedValuesOf?.('timeZone')
    if (Array.isArray(values) && values.length > 0) {
      return values.includes('UTC') ? [...values] : ['UTC', ...values]
    }
  } catch {
    // eski brauzer — fallback ro'yxat ishlatiladi
  }
  return [...FALLBACK_TIME_ZONES]
}

/** Foydalanuvchi brauzerining timezone'i; aniqlab bo'lmasa — UTC. */
export function detectBrowserTimeZone(): string {
  try {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
    if (isValidTimeZone(timeZone)) return timeZone
  } catch {
    // ignore
  }
  return DEFAULT_TIME_ZONE
}

const TIME_ZONE_CURRENCY: Record<string, SupportedCurrency> = {
  'Asia/Tashkent': 'UZS',
  'Asia/Samarkand': 'UZS',
  'Europe/Istanbul': 'TRY',
  'Asia/Istanbul': 'TRY',
  'Europe/Moscow': 'RUB',
  'Asia/Almaty': 'KZT',
  'Asia/Bishkek': 'KGS',
  'Asia/Dushanbe': 'TJS',
  'Asia/Dubai': 'AED',
  'Europe/London': 'GBP',
  'Asia/Shanghai': 'CNY',
}

/** Timezone bo'yicha taxminiy standart valyuta (topilmasa USD). */
export function suggestCurrencyForTimeZone(timeZone: string | null | undefined): SupportedCurrency {
  return (timeZone && TIME_ZONE_CURRENCY[timeZone]) || 'USD'
}

/** Ro'yxatdagi nomidan boshqacha yoziladigan shaharlarning o'zbekcha nomi — qidiruv uchun */
const UZBEK_CITY_NAMES: Record<string, string> = {
  'Asia/Tashkent': 'toshkent',
  'Asia/Samarkand': 'samarqand',
  'Asia/Almaty': 'olmaota',
  'Asia/Ashgabat': 'ashxobod',
  'Asia/Dubai': 'dubay',
  'Asia/Seoul': 'seul',
  'Europe/Moscow': 'moskva',
}

/** Qidiruv matni bo'yicha timezone'larni filtrlash (`_` bo'sh joy sifatida ham mos keladi). */
export function filterTimeZones(timeZones: readonly string[], query: string): string[] {
  const normalized = query.trim().toLowerCase().replace(/\s+/g, '_')
  if (!normalized) return [...timeZones]
  return timeZones.filter(
    (timeZone) => timeZone.toLowerCase().includes(normalized) || UZBEK_CITY_NAMES[timeZone]?.includes(normalized)
  )
}

export const CURRENCY_LABELS: Record<SupportedCurrency, string> = {
  USD: 'AQSH dollari',
  EUR: 'Yevro',
  UZS: "O'zbek so'mi",
  RUB: 'Rossiya rubli',
  KZT: "Qozog'iston tengesi",
  KGS: "Qirg'iz somi",
  TJS: 'Tojik somonisi',
  TRY: 'Turk lirasi',
  AED: 'BAA dirhami',
  GBP: 'Funt sterling',
  CNY: 'Xitoy yuani',
}

export const LOCALE_LABELS: Record<SupportedLocale, string> = {
  uz: "O'zbekcha",
  ru: 'Ruscha',
  en: 'Inglizcha',
  tr: 'Turkcha',
}

export const CURRENCY_OPTIONS = SUPPORTED_CURRENCIES.map((code) => ({
  value: code,
  label: `${code} — ${CURRENCY_LABELS[code]}`,
}))
