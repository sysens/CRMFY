export function serializeRedisValue(value: unknown): string {
  if (typeof value === "string") {
    return value
  }

  const serialized = JSON.stringify(value)
  return serialized ?? String(value)
}

export function maybeDeserialize<T>(value: string): T | string {
  const trimmed = value.trim()
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      return JSON.parse(trimmed) as T
    } catch {
      return value
    }
  }
  return value
}

export function toScoredEntries(raw: string[]): Array<{ member: string; score: number }> {
  const result: Array<{ member: string; score: number }> = []
  for (let i = 0; i < raw.length; i += 2) {
    const member = raw[i]
    const score = Number(raw[i + 1])
    if (member !== undefined && Number.isFinite(score)) {
      result.push({ member, score })
    }
  }
  return result
}
