import { readFile } from "node:fs/promises"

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

const apiBase = process.env.DOKPLOY_API_URL.replace(/\/+$/, "")
const apiKey = process.env.DOKPLOY_API_KEY
const composeId = process.env.DOKPLOY_COMPOSE_ID
const targetAppImage = process.env.TARGET_APP_IMAGE
const dryRun = process.env.DOKPLOY_DRY_RUN === "true"

async function dokployRequest(path, init = {}) {
  const response = await fetch(`${apiBase}${path}`, {
    ...init,
    headers: {
      accept: "application/json",
      "x-api-key": apiKey,
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...(init.headers ?? {}),
    },
  })

  const responseText = await response.text()
  const payload = responseText.length > 0 ? JSON.parse(responseText) : null

  if (!response.ok) {
    const message = payload?.message || response.statusText || "Unknown Dokploy API error"
    throw new Error(`[dokploy] ${path} failed (${response.status}): ${message}`)
  }

  return payload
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

  const composeFile = await readFile("docker-compose.yml", "utf8")
  const nextEnv = upsertEnvValue(compose.env ?? "", "APP_IMAGE", targetAppImage)

  if (dryRun) {
    console.log(`[dokploy] Dry run succeeded for compose ${compose.name} (${compose.composeId})`)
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

  console.log(`[dokploy] Synced compose ${compose.name} and triggered deploy for ${targetAppImage}`)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
