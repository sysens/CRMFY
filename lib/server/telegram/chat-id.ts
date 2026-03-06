function normalizeTelegramChatId(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) return ''
  const unsigned = trimmed.startsWith('-') ? trimmed.slice(1) : trimmed
  const digitsOnly = unsigned.replace(/\D/g, '')
  if (digitsOnly.startsWith('100') && digitsOnly.length > 3) {
    return digitsOnly.slice(3)
  }
  return digitsOnly || unsigned
}

export function buildTelegramChatIdVariants(value: string): string[] {
  const raw = value.trim()
  const normalized = normalizeTelegramChatId(raw)
  const variants = new Set<string>()

  if (raw) variants.add(raw)
  if (normalized) {
    variants.add(normalized)
    variants.add(`-${normalized}`)
    variants.add(`100${normalized}`)
    variants.add(`-100${normalized}`)
  }

  return Array.from(variants)
}
