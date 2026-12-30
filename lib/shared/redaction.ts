export type RedactableJsonValue =
  | string
  | number
  | boolean
  | null
  | RedactableJsonValue[]
  | { [key: string]: RedactableJsonValue }

interface RedactionOptions {
  maxDepth?: number
  maxStringLength?: number
  maxArrayLength?: number
}

const DEFAULT_MAX_DEPTH = 6
const DEFAULT_MAX_STRING_LENGTH = 800
const DEFAULT_MAX_ARRAY_LENGTH = 50

export const SENSITIVE_KEY_PATTERNS = [
  "password",
  "token",
  "secret",
  "authorization",
  "apikey",
  "signature",
  "cookie",
]

function normalizeKey(key: string): string {
  return key.replace(/[^a-z0-9]/gi, "").toLowerCase()
}

export function isSensitiveKey(key: string): boolean {
  const normalized = normalizeKey(key)
  return SENSITIVE_KEY_PATTERNS.some((pattern) => normalized.includes(pattern))
}

export function sanitizeSensitiveJson(
  value: RedactableJsonValue,
  options: RedactionOptions = {},
  depth: number = 0
): RedactableJsonValue {
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH
  const maxStringLength = options.maxStringLength ?? DEFAULT_MAX_STRING_LENGTH
  const maxArrayLength = options.maxArrayLength ?? DEFAULT_MAX_ARRAY_LENGTH

  if (depth > maxDepth) {
    return "[depth-limited]"
  }

  if (typeof value === "string") {
    return value.length > maxStringLength
      ? `${value.slice(0, maxStringLength)}...[truncated]`
      : value
  }

  if (Array.isArray(value)) {
    return value
      .slice(0, maxArrayLength)
      .map((entry) => sanitizeSensitiveJson(entry, options, depth + 1))
  }

  if (value && typeof value === "object") {
    const sanitized: { [key: string]: RedactableJsonValue } = {}
    for (const [key, child] of Object.entries(value)) {
      sanitized[key] = isSensitiveKey(key)
        ? "[REDACTED]"
        : sanitizeSensitiveJson(child, options, depth + 1)
    }
    return sanitized
  }

  return value
}
