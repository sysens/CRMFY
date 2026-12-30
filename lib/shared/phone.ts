/**
 * Yagona telefon raqami normalizatori (E.164 ko'rinishi: "+<country><national>").
 *
 * libphonenumber o'rnatilmagan, shuning uchun minimal qoidalar:
 *  - "+" yoki "00" bilan boshlangan raqam — xalqaro, faqat raqamlar qoldiriladi;
 *  - mamlakat kodi bo'lmagan mahalliy raqamga workspace mamlakatining (settings.country)
 *    kodi qo'shiladi; trunk prefiks (0 / RU-KZ uchun 8) olib tashlanadi;
 *  - mamlakat noma'lum bo'lsa — eski xatti-harakat: "+<raqamlar>".
 *
 * Client va server uchun umumiy — server-only import qilmang.
 */

export const COUNTRY_CALLING_CODES: Readonly<Record<string, string>> = {
  UZ: "998",
  TR: "90",
  KZ: "7",
  RU: "7",
  KG: "996",
  TJ: "992",
  AE: "971",
  US: "1",
  GB: "44",
  DE: "49",
}

/** Mamlakat kodisiz milliy raqamning maksimal uzunligi (taxminiy) */
const MAX_NATIONAL_LENGTH: Readonly<Record<string, number>> = {
  UZ: 9,
  TR: 10,
  KZ: 10,
  RU: 10,
  KG: 9,
  TJ: 9,
  AE: 9,
  US: 10,
  GB: 10,
  DE: 11,
}

/** E.164 15 raqam; qo'shimcha (extension) uchun biroz zaxira — eski sanitizePhoneNumber bilan mos */
const MAX_DIGITS = 19

export function getCountryCallingCode(country?: string | null): string | null {
  if (!country) return null
  return COUNTRY_CALLING_CODES[country.trim().toUpperCase()] ?? null
}

export interface NormalizePhoneOptions {
  /** ISO-3166 alpha-2 (workspace settings.country), masalan "UZ" */
  defaultCountry?: string | null
}

/**
 * Raqamni "+<digits>" ko'rinishiga keltiradi. Bo'sh / juda qisqa bo'lsa null.
 */
export function normalizePhoneNumber(
  raw: string | null | undefined,
  options: NormalizePhoneOptions = {}
): string | null {
  if (typeof raw !== "string") return null
  const trimmed = raw.trim()
  if (!trimmed) return null

  const isExplicitInternational = trimmed.startsWith("+")
  let digits = trimmed.replace(/\D/g, "")
  if (!digits) return null

  if (!isExplicitInternational && digits.startsWith("00")) {
    digits = digits.replace(/^00+/, "")
    return finalize(digits)
  }

  if (isExplicitInternational) {
    return finalize(digits)
  }

  const country = options.defaultCountry?.trim().toUpperCase() || null
  const callingCode = getCountryCallingCode(country)
  if (!country || !callingCode) {
    return finalize(digits)
  }

  const maxNational = MAX_NATIONAL_LENGTH[country] ?? 10

  // RU/KZ: 8XXXXXXXXXX (11 raqam) — trunk "8"
  if (callingCode === "7" && digits.length === 11 && digits.startsWith("8")) {
    return finalize(`7${digits.slice(1)}`)
  }

  // Raqam allaqachon mamlakat kodi bilan yozilgan (masalan UZ: 998901234567)
  if (digits.startsWith(callingCode) && digits.length > maxNational) {
    return finalize(digits)
  }

  // Trunk prefiks "0" (TR: 05321234567, GB/DE: 0...)
  if (digits.startsWith("0")) {
    const national = digits.replace(/^0+/, "")
    if (!national) return null
    return finalize(`${callingCode}${national}`)
  }

  if (digits.length <= maxNational) {
    return finalize(`${callingCode}${digits}`)
  }

  // Milliy uzunlikdan uzun va mamlakat kodi bilan boshlanmaydi — boshqa mamlakat kodi deb hisoblaymiz
  return finalize(digits)
}

/**
 * Qo'lda kiritilgan raqam haqiqiy telefonga o'xshaydimi: faqat telefon belgilari va
 * E.164 uzunligi (9–15 raqam). normalizePhoneNumber "12" yoki "abc1" ni ham qabul qiladi.
 */
export function isValidPhoneInput(raw: string, options: NormalizePhoneOptions = {}): boolean {
  if (!/^\+?[\d\s().-]+$/.test(raw.trim())) return false
  const digits = normalizePhoneNumber(raw, options)?.slice(1) ?? ""
  return digits.length >= 9 && digits.length <= 15
}

/** Qidiruv uchun: "+998 90 123-45-67" → "998901234567"; telefon ko'rinishida bo'lmasa — null */
export function phoneSearchDigits(query: string): string | null {
  return /^\+?[\d\s()-]*\d[\d\s()-]*$/.test(query.trim()) ? query.replace(/\D/g, "") : null
}

function finalize(digits: string): string | null {
  if (!digits) return null
  return `+${digits.slice(0, MAX_DIGITS)}`
}

/**
 * Qidiruv/dedup uchun nomzodlar: normallashtirilgan qiymat + eski saqlash formatlari
 * ("+<raqamlar>" va "+"siz raqamlar) — eski yozuvlar bilan ham moslashish uchun.
 */
export function phoneLookupCandidates(
  raw: string | null | undefined,
  options: NormalizePhoneOptions = {}
): string[] {
  if (typeof raw !== "string") return []
  const digits = raw.replace(/\D/g, "")
  if (!digits) return []

  const candidates = new Set<string>()
  const normalized = normalizePhoneNumber(raw, options)
  if (normalized) {
    candidates.add(normalized)
    candidates.add(normalized.slice(1))
  }
  candidates.add(`+${digits}`)
  candidates.add(digits)
  return [...candidates]
}
