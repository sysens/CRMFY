export interface RuntimeLogContext {
  serviceName: string
  runtimeOrigin: "localhost" | "server"
  hostHint: string
}

const SERVICE_ENV_KEYS = [
  "DOKPLOY_SERVICE_NAME",
  "DOKPLOY_APP_NAME",
  "DOKPLOY_PROJECT_NAME",
  "SERVICE_NAME",
  "APP_NAME",
  "RAILWAY_SERVICE_NAME",
  "VERCEL_PROJECT_PRODUCTION_URL",
] as const

const HOST_ENV_KEYS = [
  "APP_URL",
  "NEXT_PUBLIC_APP_URL",
  "PUBLIC_APP_URL",
  "NEXTAUTH_URL",
  "VERCEL_URL",
  "DOKPLOY_DOMAIN",
  "HOSTNAME",
] as const

function readFirstEnv(keys: readonly string[]): string | null {
  for (const key of keys) {
    const value = process.env[key]?.trim()
    if (value) {
      return value
    }
  }

  return null
}

function isLocalRuntime(value: string | null): boolean {
  if (process.env.NODE_ENV === "development") {
    return true
  }

  const normalizedValue = value?.toLowerCase() ?? ""
  return (
    normalizedValue.includes("localhost") ||
    normalizedValue.includes("127.0.0.1") ||
    normalizedValue.includes("::1")
  )
}

export function resolveRuntimeLogContext(): RuntimeLogContext {
  const serviceName = readFirstEnv(SERVICE_ENV_KEYS) ?? "unknown-service"
  const hostHint = readFirstEnv(HOST_ENV_KEYS) ?? "unknown-host"

  return {
    serviceName,
    runtimeOrigin: isLocalRuntime(hostHint) ? "localhost" : "server",
    hostHint,
  }
}
