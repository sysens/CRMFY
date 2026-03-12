function normalizeOrigin(value: string): string | null {
  try {
    return new URL(value).origin
  } catch {
    return null
  }
}

const DEFAULT_DEV_ORIGINS = [
  "http://localhost:3000",
  "http://127.0.0.1:3000",
] as const

export function getDevelopmentOrigins(): string[] {
  const configuredOrigins = (process.env.DEV_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((origin) => normalizeOrigin(origin.trim()))
    .filter((origin): origin is string => origin !== null)

  return Array.from(new Set([...DEFAULT_DEV_ORIGINS, ...configuredOrigins]))
}

export function getDevelopmentConnectSources(): string[] {
  const sources = new Set<string>()

  for (const origin of getDevelopmentOrigins()) {
    const parsed = new URL(origin)
    const hostname = parsed.hostname

    sources.add(`${parsed.protocol}//${hostname}:*`)
    if (parsed.protocol === "http:") {
      sources.add(`ws://${hostname}:*`)
      sources.add(`wss://${hostname}:*`)
    } else if (parsed.protocol === "https:") {
      sources.add(`wss://${hostname}:*`)
    }
  }

  return Array.from(sources)
}
