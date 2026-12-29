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

function normalizeUrl(value?: string | null): string | null {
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

function getConfiguredAppUrl(): string | null {
  for (const key of ENV_URL_KEYS) {
    const envUrl = normalizeUrl(process.env[key])
    if (envUrl) {
      return envUrl
    }
  }

  return null
}

function getFirstHeaderValue(value: string | null): string | null {
  if (!value) {
    return null
  }

  const firstValue = value.split(",")[0]?.trim()
  return firstValue || null
}

function getRequestOrigin(source: RequestUrlSource): string | null {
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

function getRequestProtocol(source: RequestUrlSource): string | null {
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

export function getAppUrlBase(fallback = ""): string {
  return getConfiguredAppUrl() || normalizeUrl(fallback) || ""
}

export function getAppUrlBaseForInternalFetch(requestOrigin?: string): string {
  const base = getAppUrlBase(requestOrigin || "")
  if (process.env.NODE_ENV === "development" && base.startsWith("https://")) {
    return base.replace(/^https:\/\//, "http://")
  }

  return base
}

/**
 * Email'dagi (parolni tiklash, taklif, email tasdiqlash) havolalar uchun ilova URL'i.
 * Productionda faqat APP_URL / NEXT_PUBLIC_APP_URL ishlatiladi: so'rovdagi Host /
 * X-Forwarded-Host headerlari tajovuzkor tomonidan boshqarilishi mumkin (host header
 * injection → reset token o'g'irlash), shuning uchun ular faqat developmentda ishlatiladi.
 */
export function resolveAppUrl(source?: RequestUrlSource): string {
  const configuredUrl = getConfiguredAppUrl()
  if (configuredUrl) {
    return configuredUrl
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error("APP_URL must be configured in production to build absolute links")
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
