const ALLOWED_TAGS = ['b', 'i', 'u', 's', 'a', 'br', 'p', 'ul', 'ol', 'li', 'strong', 'em']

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

export function sanitizeText(text: string): string {
  return text
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;')
    .replace(/\//g, '&#x2F;')
}

export function sanitizeFilename(filename: string): string {
  return filename
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/\.{2,}/g, '.')
    .slice(0, 255)
}

export function sanitizeUrl(url: string): string {
  try {
    const parsed = new URL(url)
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return ''
    }
    return parsed.toString()
  } catch {
    return ''
  }
}

export function isValidUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}

export function sanitizeSearchQuery(query: string, maxLength = 100): string {
  return query
    .replace(/[^\w\s@.+-]/g, '')
    .slice(0, maxLength)
    .trim()
}

export function sanitizePhoneNumber(phone: string): string {
  return phone.replace(/[^\d+]/g, '').slice(0, 20)
}

export function sanitizeEmail(email: string): string {
  return email.toLowerCase().trim().slice(0, 254)
}
