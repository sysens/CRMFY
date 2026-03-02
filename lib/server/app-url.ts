type RequestUrlSource = {
  headers: {
    get(name: string): string | null
  }
  nextUrl?: {
    origin: string
    protocol: string
  }
  url?: string
}

const ENV_URL_KEYS = ["APP_URL", "NEXT_PUBLIC_APP_URL"] as const

function normalizeUrl(value?: string | null) {
  if (!value) {
    return null
  }

  const trimmed = value.trim()
  if (!trimmed) {
    return null
  }

  try {
    new URL(trimmed)
    return trimmed.replace(/\/+$/, "")
  } catch {
    return null
  }
}

function getFirstHeaderValue(value: string | null) {
  if (!value) {
    return null
  }

  const firstValue = value.split(",")[0]?.trim()
  return firstValue || null
}

function getRequestOrigin(source: RequestUrlSource) {
  if (source.nextUrl?.origin) {
    return normalizeUrl(source.nextUrl.origin)
  }

  if (!source.url) {
    return null
  }

  try {
    return normalizeUrl(new URL(source.url).origin)
  } catch {
    return null
  }
}

function getRequestProtocol(source: RequestUrlSource) {
  const forwardedProto = getFirstHeaderValue(source.headers.get("x-forwarded-proto"))
  if (forwardedProto) {
    return forwardedProto.replace(/:$/, "")
  }

  if (source.nextUrl?.protocol) {
    return source.nextUrl.protocol.replace(/:$/, "")
  }

  if (!source.url) {
    return null
  }

  try {
    return new URL(source.url).protocol.replace(/:$/, "")
  } catch {
    return null
  }
}

export function resolveAppUrl(source?: RequestUrlSource) {
  for (const key of ENV_URL_KEYS) {
    const envUrl = normalizeUrl(process.env[key])
    if (envUrl) {
      return envUrl
    }
  }

  if (source) {
    const host = getFirstHeaderValue(source.headers.get("x-forwarded-host"))
      || getFirstHeaderValue(source.headers.get("host"))

    if (host) {
      const protocol = getRequestProtocol(source) || "http"
      return `${protocol}://${host}`.replace(/\/+$/, "")
    }

    const origin = getRequestOrigin(source)
    if (origin) {
      return origin
    }
  }

  return "http://localhost:3000"
}
