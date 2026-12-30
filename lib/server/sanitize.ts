/**
 * Input Sanitization Module
 * 
 * Bu modul barcha user input'larni sanitize qilish uchun xizmat qiladi.
 * XSS, SQL Injection va boshqa hujumlardan himoya qiladi.
 */

/** Allowed HTML tags for sanitizeHtml function */
const ALLOWED_TAGS = ['b', 'i', 'u', 's', 'a', 'br', 'p', 'ul', 'ol', 'li', 'strong', 'em']

/** 
 * Private/internal IP ranges that should be blocked for SSRF protection
 * Includes IPv4 and IPv6 private, loopback, and link-local addresses
 */
const PRIVATE_IP_RANGES = [
  // IPv4 private ranges
  /^10\./,
  /^172\.(1[6-9]|2[0-9]|3[0-1])\./,
  /^192\.168\./,
  // IPv4 loopback
  /^127\./,
  // IPv4 link-local
  /^169\.254\./,
  // IPv6 loopback
  /^::1$/,
  /^0:0:0:0:0:0:0:1$/,
  // IPv6 private
  /^fc00:/i,
  /^fd00:/i,
  // IPv6 link-local
  /^fe80:/i,
  // Metadata endpoints (AWS, GCP, Azure)
  /^169\.254\.169\.254$/,
  /^metadata\.google\.internal$/i,
  /^169\.254\.170\.2$/,
]

/** Blocked hostnames for SSRF protection */
const BLOCKED_HOSTNAMES = [
  'localhost',
  '0.0.0.0',
  '[::1]',
  'metadata.google.internal',
  'metadata',
  'instance-data',
]

/**
 * Sanitize HTML content by removing dangerous tags and attributes
 * Only allows safe tags defined in ALLOWED_TAGS
 */
export function sanitizeHtml(dirty: string): string {
  let clean = dirty
  const tagPattern = /<\/?([a-zA-Z][a-zA-Z0-9]*)\b[^>]*>/gi
  clean = clean.replace(tagPattern, (match, tagName) => {
    const lowerTag = tagName.toLowerCase()
    if (ALLOWED_TAGS.includes(lowerTag)) {
      if (match.startsWith('</')) {
        return `</${lowerTag}>`
      }
      if (lowerTag === 'a') {
        const hrefMatch = match.match(/href=["']([^"']*)["']/i)
        const href = hrefMatch ? hrefMatch[1] : ''
        if (href && (href.startsWith('http://') || href.startsWith('https://'))) {
          return `<a href="${href}" target="_blank" rel="noopener noreferrer">`
        }
        return '<a>'
      }
      return `<${lowerTag}>`
    }
    return ''
  })
  clean = clean.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
  clean = clean.replace(/on\w+\s*=\s*["'][^"']*["']/gi, '')
  clean = clean.replace(/javascript:/gi, '')
  return clean
}

/**
 * Escape special HTML characters to prevent XSS.
 *
 * FAQAT HTML matn ichiga qo'lda joylashtirish (email shablon, server-rendered HTML) uchun.
 * Bazaga saqlanadigan matnlar uchun ishlatmang — React o'zi escape qiladi, aks holda
 * "O'g'il" → "O&#x27;g&#x27;il" bo'lib saqlanadi. Saqlash uchun `sanitizePlainText`.
 */
export function sanitizeText(text: string): string {
  return text
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;')
    .replace(/\//g, '&#x2F;')
}

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS_PATTERN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g
// eslint-disable-next-line no-control-regex
const SINGLE_LINE_BREAKS_PATTERN = /[\r\n\t\u2028\u2029]+/g

/**
 * Bazaga xom (raw) holda saqlanadigan qisqa matnlar (ism, sarlavha) uchun:
 * boshqaruv belgilarini olib tashlaydi, qator uzilishlarini bitta bo'shliqqa almashtiradi,
 * trim qiladi va uzunlikni cheklaydi. HTML-encode QILMAYDI.
 */
export function sanitizePlainText(text: string, maxLength = 255): string {
  return text
    .replace(CONTROL_CHARS_PATTERN, '')
    .replace(SINGLE_LINE_BREAKS_PATTERN, ' ')
    .trim()
    .slice(0, maxLength)
    .trim()
}

/**
 * Sanitize filename to prevent path traversal attacks
 */
export function sanitizeFilename(filename: string): string {
  return filename
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/\.{2,}/g, '.')
    .slice(0, 255)
}

/**
 * Check if a hostname/IP is private or internal
 * Used for SSRF protection
 */
function isPrivateOrInternalHost(hostname: string): boolean {
  const lowerHostname = hostname.toLowerCase()
  
  // Check blocked hostnames
  if (BLOCKED_HOSTNAMES.includes(lowerHostname)) {
    return true
  }
  
  // Check private IP ranges
  for (const pattern of PRIVATE_IP_RANGES) {
    if (pattern.test(hostname)) {
      return true
    }
  }
  
  // Check for localhost variants
  if (lowerHostname.endsWith('.localhost') || lowerHostname.endsWith('.local')) {
    return true
  }
  
  return false
}

/**
 * Sanitize and validate URL for safe external requests
 * Implements SSRF protection by blocking internal/private addresses
 * 
 * @param url - URL to sanitize
 * @param options - Optional configuration
 * @returns Sanitized URL or empty string if invalid/blocked
 */
export function sanitizeUrl(url: string, options?: { 
  allowPrivate?: boolean
  allowedProtocols?: string[] 
}): string {
  const { 
    allowPrivate = false, 
    allowedProtocols = ['http:', 'https:'] 
  } = options ?? {}
  
  try {
    const parsed = new URL(url)
    
    // Check protocol
    if (!allowedProtocols.includes(parsed.protocol)) {
      return ''
    }
    
    // SSRF Protection: Block private/internal addresses unless explicitly allowed
    if (!allowPrivate && isPrivateOrInternalHost(parsed.hostname)) {
      return ''
    }
    
    // Block URLs with credentials
    if (parsed.username || parsed.password) {
      return ''
    }
    
    // Block non-standard ports for common protocols
    if (parsed.protocol === 'http:' && parsed.port && parsed.port !== '80') {
      // Allow common development ports only in development
      const allowedPorts = ['3000', '8080', '8000', '5000']
      if (!allowedPorts.includes(parsed.port)) {
        return ''
      }
    }
    if (parsed.protocol === 'https:' && parsed.port && parsed.port !== '443') {
      return ''
    }
    
    return parsed.toString()
  } catch {
    return ''
  }
}

/**
 * Validate URL is safe for server-side requests (SSRF-safe)
 * More strict than sanitizeUrl - specifically for fetch/axios calls
 */
export function isSSRFSafeUrl(url: string): boolean {
  const sanitized = sanitizeUrl(url, { allowPrivate: false })
  return sanitized !== '' && sanitized === url
}

/**
 * Validate UUID format
 */
export function isValidUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}

/**
 * Sanitize search query to prevent injection attacks
 */
// Unicode harflar (kirill, turk, o'zbek ʻ/ʼ) ham qidiruvda qolishi kerak — `\w` faqat ASCII.
// \u2018/\u2019/` — telefon klaviaturasi "O‘tkir" kabi ismlarda qo'yadigan apostroflar.
// RegExp konstruktori: tsconfig target ES2017 literal `\p{..}` ni rad etmasligi uchun.
const SEARCH_QUERY_DISALLOWED_PATTERN = new RegExp("[^\\p{L}\\p{M}\\p{N}_\\s@.+'`\u2018\u2019-]", "gu")

export function sanitizeSearchQuery(query: string, maxLength = 100): string {
  return query
    .replace(SEARCH_QUERY_DISALLOWED_PATTERN, '')
    .slice(0, maxLength)
    .trim()
}

/**
 * Sanitize phone number to digits and plus sign only
 */
export function sanitizePhoneNumber(phone: string): string {
  return phone.replace(/[^\d+]/g, '').slice(0, 20)
}

/**
 * Sanitize email address
 */
export function sanitizeEmail(email: string): string {
  return email.toLowerCase().trim().slice(0, 254)
}

/**
 * Sanitize JSON input by removing potentially dangerous keys
 */
export function sanitizeJsonInput<T extends Record<string, unknown>>(
  input: T,
  options?: { 
    maxDepth?: number
    maxKeys?: number 
  }
): T {
  const { maxDepth = 10, maxKeys = 100 } = options ?? {}
  
  function sanitizeObject(obj: unknown, depth: number): unknown {
    if (depth > maxDepth) {
      return null
    }
    
    if (Array.isArray(obj)) {
      return obj.slice(0, maxKeys).map(item => sanitizeObject(item, depth + 1))
    }
    
    if (obj !== null && typeof obj === 'object') {
      const result: Record<string, unknown> = {}
      const keys = Object.keys(obj as Record<string, unknown>).slice(0, maxKeys)
      
      for (const key of keys) {
        // Skip prototype pollution keys
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
          continue
        }
        result[key] = sanitizeObject((obj as Record<string, unknown>)[key], depth + 1)
      }
      
      return result
    }
    
    return obj
  }
  
  return sanitizeObject(input, 0) as T
}
