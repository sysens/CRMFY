export interface ErrorLike {
  name?: string | null
  message?: string | null
  code?: string | null
}

export interface ErrorPresentation {
  title: string
  message: string
  debugMessage: string | null
}

const DATABASE_CONNECTION_PATTERNS = [
  "can't reach database server",
  "failed to connect to database",
  "connection refused",
  "connection reset",
  "connect econnrefused",
  "connect etimedout",
  "connection terminated",
  "timeout exceeded when trying to connect",
  "is not queryable",
  "database circuit breaker is open",
  "p1001",
  "p1002",
  "p1017",
] as const

const DATABASE_CONFIGURATION_PATTERNS = [
  "database_url environment variable is required",
  "database_url is required",
  "error validating datasource",
  "the url must start with the protocol",
] as const

function normalizeMessage(message?: string | null): string {
  return (message ?? "").replace(/\s+/g, " ").trim()
}

function limitMessage(message: string, maxLength: number): string {
  if (message.length <= maxLength) {
    return message
  }

  return `${message.slice(0, maxLength - 1).trimEnd()}…`
}

export function isDatabaseConnectionError(error?: ErrorLike | null): boolean {
  const message = normalizeMessage(error?.message).toLowerCase()
  const code = (error?.code ?? "").toLowerCase()
  const combined = `${code} ${message}`

  return DATABASE_CONNECTION_PATTERNS.some((pattern) => combined.includes(pattern))
}

export function isDatabaseConfigurationError(error?: ErrorLike | null): boolean {
  const message = normalizeMessage(error?.message).toLowerCase()
  return DATABASE_CONFIGURATION_PATTERNS.some((pattern) => message.includes(pattern))
}

export function getErrorPresentation(error?: ErrorLike | null): ErrorPresentation {
  const message = normalizeMessage(error?.message)

  if (isDatabaseConfigurationError(error)) {
    return {
      title: "Database sozlanmagan",
      message:
        "Tizim ma'lumotlar bazasi sozlamalarini o'qiy olmadi. DATABASE_URL va DIRECT_URL qiymatlarini tekshiring.",
      debugMessage: limitMessage(message, 600) || null,
    }
  }

  if (isDatabaseConnectionError(error)) {
    return {
      title: "Ma'lumotlar bazasiga ulanib bo'lmadi",
      message:
        "Tizim hozir ma'lumotlar bazasiga ulana olmadi. Agar lokal ishlatayotgan bo'lsangiz, DATABASE_URL va DIRECT_URL shu kompyuterdan ochiladigan hostga qarayotganini tekshiring.",
      debugMessage: limitMessage(message, 600) || null,
    }
  }

  return {
    title: "Xatolik yuz berdi",
    message: "Kutilmagan xatolik yuz berdi. Iltimos, qayta urinib ko'ring.",
    debugMessage: message ? limitMessage(message, 600) : null,
  }
}
