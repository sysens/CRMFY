import { DEFAULT_RETURN_URL } from "../constants"

// Faqat parsing uchun ishlatiladigan sun'iy origin (server va client'da bir xil ishlaydi).
const PARSE_BASE_ORIGIN = "https://return-url.invalid"

// ASCII control belgilar (tab, newline va h.k.) — brauzer URL parserlari ularni olib tashlaydi
// va `/\t/evil.com` kabi qiymatlar `//evil.com` ga aylanib qolishi mumkin.
const CONTROL_CHAR_PATTERN = /[\u0000-\u001F\u007F]/

function containsUnsafeCharacters(value: string): boolean {
  if (CONTROL_CHAR_PATTERN.test(value) || value.includes("\\")) {
    return true
  }

  // Percent-encoded control belgilar yoki backslash (`/%09/evil.com`, `/%5Cevil.com`).
  try {
    const decoded = decodeURIComponent(value)
    return CONTROL_CHAR_PATTERN.test(decoded) || decoded.includes("\\") || decoded.startsWith("//")
  } catch {
    // Noto'g'ri percent-encoding — xavfsizlik uchun rad etamiz.
    return true
  }
}

/**
 * Login'dan keyingi redirect manzilini faqat shu sayt ichidagi nisbiy yo'l bo'lishiga
 * kafolatlaydi. Aks holda DEFAULT_RETURN_URL qaytaradi.
 */
export function sanitizeReturnUrl(returnUrl?: string | null): string {
  const normalized = returnUrl?.trim()

  if (!normalized) {
    return DEFAULT_RETURN_URL
  }

  if (!normalized.startsWith("/") || normalized.startsWith("//") || normalized.startsWith("/\\")) {
    return DEFAULT_RETURN_URL
  }

  if (normalized.includes("://") || containsUnsafeCharacters(normalized)) {
    return DEFAULT_RETURN_URL
  }

  let parsed: URL
  try {
    parsed = new URL(normalized, PARSE_BASE_ORIGIN)
  } catch {
    return DEFAULT_RETURN_URL
  }

  if (parsed.origin !== PARSE_BASE_ORIGIN) {
    return DEFAULT_RETURN_URL
  }

  const path = parsed.pathname
  if (!path.startsWith("/") || path.startsWith("//") || path.startsWith("/\\")) {
    return DEFAULT_RETURN_URL
  }

  return `${path}${parsed.search}${parsed.hash}`
}
