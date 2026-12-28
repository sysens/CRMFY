/**
 * Ro'yxatdan o'tish / email o'zgartirish uchun domen siyosati.
 *
 * - `EMAIL_ALLOWED_DOMAINS` (vergul bilan ajratilgan) berilsa — faqat shu domenlar qabul qilinadi.
 * - Aks holda har qanday domen (korporativ ham) qabul qilinadi, bir martalik (disposable)
 *   pochta xizmatlari va `EMAIL_BLOCKED_DOMAINS` dagi domenlar bundan mustasno.
 */

export const DISPOSABLE_EMAIL_DOMAINS = [
  "mailinator.com",
  "guerrillamail.com",
  "guerrillamail.net",
  "sharklasers.com",
  "10minutemail.com",
  "temp-mail.org",
  "tempmail.com",
  "tempmail.dev",
  "yopmail.com",
  "trashmail.com",
  "getnada.com",
  "dispostable.com",
  "throwawaymail.com",
  "maildrop.cc",
  "fakeinbox.com",
  "mohmal.com",
] as const

const EMAIL_PATTERN = /^[^\s@]+@([a-z0-9-]+\.)+[a-z]{2,}$/i

function parseDomainList(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
}

export function getEmailDomain(email: string): string | null {
  const normalized = email.trim().toLowerCase()
  if (!EMAIL_PATTERN.test(normalized)) return null
  return normalized.split("@")[1] ?? null
}

export function isAllowedEmailDomain(email: string): boolean {
  const domain = getEmailDomain(email)
  if (!domain) return false

  const allowList = parseDomainList(process.env.EMAIL_ALLOWED_DOMAINS)
  if (allowList.length > 0) {
    return allowList.includes(domain)
  }

  const blockList = new Set<string>([
    ...DISPOSABLE_EMAIL_DOMAINS,
    ...parseDomainList(process.env.EMAIL_BLOCKED_DOMAINS),
  ])
  return !blockList.has(domain)
}

export const EMAIL_DOMAIN_NOT_ALLOWED_MESSAGE =
  "Bu email domeni qabul qilinmaydi. Iltimos, doimiy (bir martalik bo'lmagan) email manzilidan foydalaning."
