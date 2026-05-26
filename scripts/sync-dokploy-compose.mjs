import { readFile } from "node:fs/promises"
import { setTimeout as sleep } from "node:timers/promises"

const REQUIRED_ENV = [
  "DOKPLOY_API_URL",
  "DOKPLOY_API_KEY",
  "DOKPLOY_COMPOSE_ID",
  "TARGET_APP_IMAGE",
]

const missing = REQUIRED_ENV.filter((key) => {
  const value = process.env[key]
  return typeof value !== "string" || value.trim().length === 0
})

if (missing.length > 0) {
  console.error(`[dokploy] Missing required environment variables: ${missing.join(", ")}`)
  process.exit(1)
}

function requiredEnv(key) {
  const value = process.env[key]
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`[dokploy] Missing required environment variable: ${key}`)
  }

  return value.trim()
}

function positiveIntegerEnv(key, defaultValue) {
  const value = process.env[key]
  if (typeof value !== "string" || value.trim().length === 0) {
    return defaultValue
  }

  const parsed = Number.parseInt(value, 10)
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`[dokploy] ${key} must be a positive integer`)
  }

  return parsed
}

function normalizeApiBase(value) {
  const normalized = value.replace(/\/+$/, "")
  const parsed = new URL(normalized)

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("[dokploy] DOKPLOY_API_URL must start with http:// or https://")
  }

  return normalized
}

const apiBase = normalizeApiBase(requiredEnv("DOKPLOY_API_URL"))
const apiHost = new URL(apiBase).host
const apiKey = requiredEnv("DOKPLOY_API_KEY")
const composeId = requiredEnv("DOKPLOY_COMPOSE_ID")
const targetAppImage = requiredEnv("TARGET_APP_IMAGE")
const dryRun = process.env.DOKPLOY_DRY_RUN === "true"
const requestTimeoutMs = positiveIntegerEnv("DOKPLOY_REQUEST_TIMEOUT_MS", 30_000)
const requestRetries = positiveIntegerEnv("DOKPLOY_REQUEST_RETRIES", 3)

class DokployRequestError extends Error {
  constructor(message, retryable) {
    super(message)
    this.retryable = retryable
  }
}

function parseJsonResponse(responseText) {
  if (responseText.trim().length === 0) {
    return null
  }

  try {
    return JSON.parse(responseText)
  } catch {
    return { message: responseText.slice(0, 500) }
  }
}

function getPayloadMessage(payload) {
  if (
    payload !== null &&
    typeof payload === "object" &&
    "message" in payload &&
    typeof payload.message === "string" &&
    payload.message.trim().length > 0
  ) {
    return payload.message
  }

  if (
    payload !== null &&
    typeof payload === "object" &&
    "error" in payload &&
    typeof payload.error === "string" &&
    payload.error.trim().length > 0
  ) {
    return payload.error
  }

  return null
}

function isRetryableStatus(status) {
  return status === 408 || status === 409 || status === 425 || status === 429 || status >= 500
}

function errorDetails(error) {
  if (!(error instanceof Error)) {
    return String(error)
  }

  const details = []
  const cause = error.cause

  if (cause !== null && typeof cause === "object") {
    for (const key of ["code", "errno", "syscall", "hostname", "address", "port"]) {
      if (key in cause) {
        const value = cause[key]
        if (typeof value === "string" || typeof value === "number") {
          details.push(`${key}=${value}`)
        }
      }
    }
  }

  return `${error.name}: ${error.message}${details.length > 0 ? ` (${details.join(", ")})` : ""}`
}

async function retryDelay(attempt) {
  const delayMs = Math.min(2_000 * attempt, 10_000)
  await sleep(delayMs)
}

async function dokployRequest(path, init = {}) {
  const method = init.method ?? "GET"
  let lastError = null

  for (let attempt = 1; attempt <= requestRetries; attempt += 1) {
    const abortController = new AbortController()
    const timeout = setTimeout(() => abortController.abort(), requestTimeoutMs)

    try {
      const response = await fetch(`${apiBase}${path}`, {
        ...init,
        signal: abortController.signal,
        headers: {
          accept: "application/json",
          "x-api-key": apiKey,
          ...(init.body ? { "content-type": "application/json" } : {}),
          ...(init.headers ?? {}),
        },
      })

      clearTimeout(timeout)

      const responseText = await response.text()
      const payload = parseJsonResponse(responseText)

      if (!response.ok) {
        const message = getPayloadMessage(payload) ?? response.statusText ?? "Unknown Dokploy API error"
        const requestError = new DokployRequestError(
          `[dokploy] ${method} ${path} failed (${response.status}): ${message}`,
          isRetryableStatus(response.status),
        )

        if (attempt < requestRetries && requestError.retryable) {
          console.warn(
            `[dokploy] ${method} ${path} attempt ${attempt}/${requestRetries} failed against ${apiHost}: ${message}`,
          )
          await retryDelay(attempt)
          continue
        }

        throw requestError
      }

      return payload
    } catch (error) {
      clearTimeout(timeout)
      lastError = error

      if (error instanceof DokployRequestError && !error.retryable) {
        throw error
      }

      if (attempt < requestRetries) {
        console.warn(
          `[dokploy] ${method} ${path} attempt ${attempt}/${requestRetries} failed against ${apiHost}: ${errorDetails(error)}`,
        )
        await retryDelay(attempt)
        continue
      }
    }
  }

  throw new Error(
    `[dokploy] ${method} ${path} failed after ${requestRetries} attempt(s) against ${apiHost}: ${errorDetails(lastError)}`,
  )
}

function upsertEnvValue(envText, key, value) {
  const normalized = envText.replace(/\r\n/g, "\n")
  const pattern = new RegExp(`^${key}=.*$`, "m")

  if (pattern.test(normalized)) {
    return normalized.replace(pattern, `${key}=${value}`)
  }

  if (normalized.trim().length === 0) {
    return `${key}=${value}`
  }

  return `${normalized.trimEnd()}\n${key}=${value}`
}

async function main() {
  const compose = await dokployRequest(`/compose.one?composeId=${encodeURIComponent(composeId)}`, {
    method: "GET",
  })

  if (compose === null || typeof compose !== "object") {
    throw new Error("[dokploy] /compose.one returned an invalid response")
  }

  const composeEnv = typeof compose.env === "string" ? compose.env : ""
  const composeName = typeof compose.name === "string" ? compose.name : composeId
  const composeStableId = typeof compose.composeId === "string" ? compose.composeId : composeId
  const composeFile = await readFile("docker-compose.yml", "utf8")
  const nextEnv = upsertEnvValue(composeEnv, "APP_IMAGE", targetAppImage)

  if (dryRun) {
    console.log(`[dokploy] Dry run succeeded for compose ${composeName} (${composeStableId})`)
    console.log(`[dokploy] Would sync docker-compose.yml and APP_IMAGE=${targetAppImage}`)
    return
  }

  await dokployRequest("/compose.update", {
    method: "POST",
    body: JSON.stringify({
      composeId,
      env: nextEnv,
      composeFile,
    }),
  })

  await dokployRequest("/compose.deploy", {
    method: "POST",
    body: JSON.stringify({
      composeId,
      title: "GitHub Actions deploy",
      description: `Image ${targetAppImage}`,
    }),
  })

  console.log(`[dokploy] Synced compose ${composeName} and triggered deploy for ${targetAppImage}`)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
