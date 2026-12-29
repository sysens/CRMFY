/**
 * Dokploy compose sync + deploy + verification (GitHub Actions deploy.yml).
 *
 * Oqim:
 *   1. compose.one — joriy env'dan oldingi APP_IMAGE (rollback uchun) olinadi.
 *   2. compose.update — docker-compose.yml va APP_IMAGE yangilanadi (idempotent → retry mumkin).
 *   3. compose.deploy — BIR MARTA yuboriladi (idempotent emas → retry qilinmaydi).
 *   4. deployment.allByCompose — yangi deployment `done`/`error` bo'lguncha kutiladi.
 *   5. DEPLOY_HEALTHCHECK_URL — ketma-ket muvaffaqiyatli health javoblari kutiladi.
 *   Xato bo'lsa job fail bo'ladi va rollback ko'rsatmasi (oldingi image tag) chiqariladi.
 *
 * Rejimlar:
 *   node scripts/sync-dokploy-compose.mjs                 — to'liq oqim
 *   node scripts/sync-dokploy-compose.mjs --verify-health — faqat health tekshiruvi (webhook fallback'dan keyin)
 *
 * Env (asosiy): DOKPLOY_API_URL, DOKPLOY_API_KEY, DOKPLOY_COMPOSE_ID, TARGET_APP_IMAGE
 * Env (ixtiyoriy): DOKPLOY_DRY_RUN, DOKPLOY_REQUEST_TIMEOUT_MS, DOKPLOY_REQUEST_RETRIES,
 *   DOKPLOY_DEPLOY_TIMEOUT_MS (default 15 daq), DEPLOY_HEALTHCHECK_URL, DEPLOY_HEALTHCHECK_SECRET,
 *   DEPLOY_HEALTHCHECK_TIMEOUT_MS (default 5 daq), DEPLOY_HEALTHCHECK_REQUIRED (default true agar URL berilgan bo'lsa)
 */
import { appendFileSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { setTimeout as sleep } from "node:timers/promises"

const verifyHealthOnly = process.argv.includes("--verify-health")

function optionalEnv(key) {
  const value = process.env[key]
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null
}

function requiredEnv(key) {
  const value = optionalEnv(key)
  if (!value) {
    throw new Error(`[dokploy] Missing required environment variable: ${key}`)
  }
  return value
}

function positiveIntegerEnv(key, defaultValue) {
  const value = optionalEnv(key)
  if (!value) return defaultValue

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

function writeGithubOutput(key, value) {
  const outputPath = optionalEnv("GITHUB_OUTPUT")
  if (outputPath) appendFileSync(outputPath, `${key}=${value}\n`)
}

function writeStepSummary(markdown) {
  const summaryPath = optionalEnv("GITHUB_STEP_SUMMARY")
  if (summaryPath) appendFileSync(summaryPath, `${markdown}\n`)
}

class DokployRequestError extends Error {
  constructor(message, { retryable, status }) {
    super(message)
    this.retryable = retryable
    this.status = status
  }
}

function parseJsonResponse(responseText) {
  if (responseText.trim().length === 0) return null
  try {
    return JSON.parse(responseText)
  } catch {
    return { message: responseText.slice(0, 500) }
  }
}

function getPayloadMessage(payload) {
  if (payload !== null && typeof payload === "object") {
    for (const key of ["message", "error"]) {
      if (key in payload && typeof payload[key] === "string" && payload[key].trim().length > 0) {
        return payload[key]
      }
    }
  }
  return null
}

function isRetryableStatus(status) {
  return status === 408 || status === 409 || status === 425 || status === 429 || status >= 500
}

function errorDetails(error) {
  if (!(error instanceof Error)) return String(error)

  const details = []
  const cause = error.cause
  if (cause !== null && typeof cause === "object") {
    for (const key of ["code", "errno", "syscall", "hostname", "address", "port"]) {
      if (key in cause) {
        const value = cause[key]
        if (typeof value === "string" || typeof value === "number") details.push(`${key}=${value}`)
      }
    }
  }
  return `${error.name}: ${error.message}${details.length > 0 ? ` (${details.join(", ")})` : ""}`
}

function createDokployClient({ apiBase, apiKey, requestTimeoutMs, requestRetries }) {
  const apiHost = new URL(apiBase).host

  /**
   * @param {string} path
   * @param {RequestInit & { retry?: boolean }} init
   *   retry=false — idempotent bo'lmagan so'rovlar (compose.deploy) uchun: bitta urinish.
   */
  async function request(path, init = {}) {
    const { retry = true, ...fetchInit } = init
    const method = fetchInit.method ?? "GET"
    const attempts = retry ? requestRetries : 1
    let lastError = null

    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      const abortController = new AbortController()
      const timeout = setTimeout(() => abortController.abort(), requestTimeoutMs)

      try {
        const response = await fetch(`${apiBase}${path}`, {
          ...fetchInit,
          signal: abortController.signal,
          headers: {
            accept: "application/json",
            "x-api-key": apiKey,
            ...(fetchInit.body ? { "content-type": "application/json" } : {}),
            ...(fetchInit.headers ?? {}),
          },
        })
        const responseText = await response.text()
        const payload = parseJsonResponse(responseText)

        if (!response.ok) {
          const message = getPayloadMessage(payload) ?? response.statusText ?? "Unknown Dokploy API error"
          throw new DokployRequestError(`[dokploy] ${method} ${path} failed (${response.status}): ${message}`, {
            retryable: isRetryableStatus(response.status),
            status: response.status,
          })
        }

        return payload
      } catch (error) {
        lastError = error
        const retryable = !(error instanceof DokployRequestError) || error.retryable
        if (!retryable || attempt >= attempts) break

        console.warn(
          `[dokploy] ${method} ${path} attempt ${attempt}/${attempts} failed against ${apiHost}: ${errorDetails(error)}`
        )
        await sleep(Math.min(2_000 * attempt, 10_000))
      } finally {
        clearTimeout(timeout)
      }
    }

    if (lastError instanceof DokployRequestError) throw lastError
    throw new Error(
      `[dokploy] ${method} ${path} failed after ${attempts} attempt(s) against ${apiHost}: ${errorDetails(lastError)}`
    )
  }

  return { request }
}

function upsertEnvValue(envText, key, value) {
  const normalized = envText.replace(/\r\n/g, "\n")
  const pattern = new RegExp(`^${key}=.*$`, "m")

  if (pattern.test(normalized)) return normalized.replace(pattern, `${key}=${value}`)
  if (normalized.trim().length === 0) return `${key}=${value}`
  return `${normalized.trimEnd()}\n${key}=${value}`
}

function readEnvValue(envText, key) {
  const match = envText.replace(/\r\n/g, "\n").match(new RegExp(`^${key}=(.*)$`, "m"))
  return match ? match[1].trim().replace(/^["']|["']$/g, "") : null
}

function printRollbackInstructions({ previousImage, targetImage, composeName }) {
  const lines = [
    "",
    "[dokploy] ROLLBACK:",
    previousImage
      ? `  1. Dokploy → ${composeName} → Environment: APP_IMAGE=${previousImage}`
      : "  1. Dokploy → Environment: APP_IMAGE ni oxirgi ishlagan immutable tag'ga qaytaring (GHCR → ghcr.io/<owner>/<repo>:<sha>)",
    "  2. Dokploy → Deploy (yoki GitHub Actions → Deploy workflow'ni oldingi commit uchun qayta ishga tushiring)",
    "  3. Migratsiyalar orqaga qaytarilmaydi — yangi migratsiya eski kod bilan mos ekanini tekshiring (expand/contract).",
    `  Muvaffaqiyatsiz image: ${targetImage}`,
  ]
  console.error(lines.join("\n"))
  writeStepSummary(
    [
      "### Deploy failed — rollback",
      previousImage ? `- Previous image: \`${previousImage}\`` : "- Previous image: unknown",
      `- Failed image: \`${targetImage}\``,
      "- Set `APP_IMAGE` back to the previous image in Dokploy and redeploy.",
    ].join("\n")
  )
}

function extractDeployments(payload) {
  if (Array.isArray(payload)) return payload
  if (payload && typeof payload === "object") {
    for (const key of ["deployments", "items", "data"]) {
      if (Array.isArray(payload[key])) return payload[key]
    }
  }
  return null
}

/** compose.deploy dan keyin yaratilgan deployment yakunlanishini kutadi. */
async function waitForDokployDeployment(client, { composeId, triggeredAt, timeoutMs }) {
  const deadline = Date.now() + timeoutMs
  // Server va runner soatlari orasidagi farq uchun zaxira.
  const notBefore = triggeredAt - 120_000
  let lastStatus = null

  while (Date.now() < deadline) {
    let payload
    try {
      payload = await client.request(`/deployment.allByCompose?composeId=${encodeURIComponent(composeId)}`)
    } catch (error) {
      if (error instanceof DokployRequestError && (error.status === 404 || error.status === 400 || error.status === 405)) {
        console.warn("[dokploy] deployment.allByCompose endpoint mavjud emas — faqat health tekshiruviga tayaniladi")
        return { status: "unknown" }
      }
      console.warn(`[dokploy] deployment status so'rovi xato: ${errorDetails(error)}`)
      await sleep(10_000)
      continue
    }

    const deployments = extractDeployments(payload)
    if (!deployments) {
      console.warn("[dokploy] deployment.allByCompose kutilmagan javob qaytardi — faqat health tekshiruviga tayaniladi")
      return { status: "unknown" }
    }

    const latest = deployments
      .map((deployment) => ({ ...deployment, createdAtMs: Date.parse(deployment?.createdAt ?? "") }))
      .filter((deployment) => Number.isFinite(deployment.createdAtMs) && deployment.createdAtMs >= notBefore)
      .sort((left, right) => right.createdAtMs - left.createdAtMs)[0]

    if (latest) {
      const status = String(latest.status ?? "unknown").toLowerCase()
      if (status !== lastStatus) {
        console.log(`[dokploy] deployment ${latest.deploymentId ?? "?"} status: ${status}`)
        lastStatus = status
      }
      if (status === "done") return { status: "done", deployment: latest }
      if (status === "error" || status === "failed" || status === "cancelled") {
        return { status: "error", deployment: latest }
      }
    }

    await sleep(10_000)
  }

  return { status: "timeout" }
}

/** Ketma-ket `requiredSuccesses` marta sog'lom javob kelguncha health URL'ni so'raydi. */
async function waitForHealthy({ url, secret, timeoutMs, startedAfterMs, requiredSuccesses = 3 }) {
  const deadline = Date.now() + timeoutMs
  let consecutive = 0
  let lastProblem = "no response yet"

  while (Date.now() < deadline) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 10_000)
    try {
      const response = await fetch(url, {
        headers: {
          accept: "application/json",
          "user-agent": "crmfy-deploy-verify/1.0",
          ...(secret ? { "x-health-secret": secret } : {}),
        },
        signal: controller.signal,
      })
      const payload = parseJsonResponse(await response.text())
      const status = payload && typeof payload === "object" ? payload.status : undefined
      const healthy = response.ok && (status === undefined || status === "healthy" || status === "degraded" || payload?.ok === true)

      // Detailed health (secret bilan) uptime qaytaradi: process deploy boshlangandan keyin
      // ishga tushgan bo'lishi kerak, aks holda bu hali eski container.
      let fresh = true
      if (healthy && startedAfterMs && typeof payload?.uptime === "number") {
        fresh = Date.now() - payload.uptime * 1000 >= startedAfterMs - 60_000
      }

      if (healthy && fresh) {
        consecutive += 1
        console.log(`[deploy-verify] healthy (${consecutive}/${requiredSuccesses})${status ? ` status=${status}` : ""}`)
        if (consecutive >= requiredSuccesses) return true
      } else {
        consecutive = 0
        lastProblem = !healthy ? `HTTP ${response.status}${status ? ` status=${status}` : ""}` : "old process still serving (uptime predates deploy)"
        console.warn(`[deploy-verify] not healthy yet: ${lastProblem}`)
      }
    } catch (error) {
      consecutive = 0
      lastProblem = errorDetails(error)
      console.warn(`[deploy-verify] request failed: ${lastProblem}`)
    } finally {
      clearTimeout(timer)
    }

    await sleep(10_000)
  }

  console.error(`[deploy-verify] health check timed out after ${Math.round(timeoutMs / 1000)}s: ${lastProblem}`)
  return false
}

function readHealthConfig() {
  const url = optionalEnv("DEPLOY_HEALTHCHECK_URL")
  const requiredFlag = optionalEnv("DEPLOY_HEALTHCHECK_REQUIRED")
  return {
    url,
    secret: optionalEnv("DEPLOY_HEALTHCHECK_SECRET"),
    timeoutMs: positiveIntegerEnv("DEPLOY_HEALTHCHECK_TIMEOUT_MS", 5 * 60_000),
    required: requiredFlag ? requiredFlag === "true" : Boolean(url),
  }
}

async function verifyHealth(health, startedAfterMs) {
  if (!health.url) {
    if (health.required) throw new Error("[deploy-verify] DEPLOY_HEALTHCHECK_URL is required")
    console.warn("[deploy-verify] DEPLOY_HEALTHCHECK_URL berilmagan — health tekshiruvi o'tkazib yuborildi")
    return true
  }
  console.log(`[deploy-verify] waiting for ${health.url} to become healthy`)
  return waitForHealthy({ url: health.url, secret: health.secret, timeoutMs: health.timeoutMs, startedAfterMs })
}

async function runVerifyOnly() {
  const health = readHealthConfig()
  const ok = await verifyHealth(health, Date.now())
  if (!ok) {
    printRollbackInstructions({ previousImage: optionalEnv("PREVIOUS_APP_IMAGE"), targetImage: optionalEnv("TARGET_APP_IMAGE") ?? "unknown", composeName: "compose" })
    process.exit(1)
  }
}

async function runSyncAndDeploy() {
  const missing = ["DOKPLOY_API_URL", "DOKPLOY_API_KEY", "DOKPLOY_COMPOSE_ID", "TARGET_APP_IMAGE"].filter(
    (key) => !optionalEnv(key)
  )
  if (missing.length > 0) {
    console.error(`[dokploy] Missing required environment variables: ${missing.join(", ")}`)
    process.exit(1)
  }

  const apiBase = normalizeApiBase(requiredEnv("DOKPLOY_API_URL"))
  const composeId = requiredEnv("DOKPLOY_COMPOSE_ID")
  const targetAppImage = requiredEnv("TARGET_APP_IMAGE")
  const dryRun = process.env.DOKPLOY_DRY_RUN === "true"
  const deployTimeoutMs = positiveIntegerEnv("DOKPLOY_DEPLOY_TIMEOUT_MS", 15 * 60_000)
  const health = readHealthConfig()
  const client = createDokployClient({
    apiBase,
    apiKey: requiredEnv("DOKPLOY_API_KEY"),
    requestTimeoutMs: positiveIntegerEnv("DOKPLOY_REQUEST_TIMEOUT_MS", 30_000),
    requestRetries: positiveIntegerEnv("DOKPLOY_REQUEST_RETRIES", 3),
  })

  const compose = await client.request(`/compose.one?composeId=${encodeURIComponent(composeId)}`)
  if (compose === null || typeof compose !== "object") {
    throw new Error("[dokploy] /compose.one returned an invalid response")
  }

  const composeEnv = typeof compose.env === "string" ? compose.env : ""
  const composeName = typeof compose.name === "string" ? compose.name : composeId
  const composeStableId = typeof compose.composeId === "string" ? compose.composeId : composeId
  const previousImage = readEnvValue(composeEnv, "APP_IMAGE")
  const composeFile = await readFile("docker-compose.yml", "utf8")
  const nextEnv = upsertEnvValue(composeEnv, "APP_IMAGE", targetAppImage)

  console.log(`[dokploy] compose ${composeName} (${composeStableId}): ${previousImage ?? "<none>"} -> ${targetAppImage}`)
  if (previousImage) writeGithubOutput("previous_image", previousImage)
  writeStepSummary(`- Previous image: \`${previousImage ?? "unknown"}\`\n- Target image: \`${targetAppImage}\``)

  if (dryRun) {
    console.log(`[dokploy] Dry run succeeded for compose ${composeName} (${composeStableId})`)
    console.log(`[dokploy] Would sync docker-compose.yml and APP_IMAGE=${targetAppImage}`)
    return
  }

  // compose.update idempotent (bir xil env/composeFile) — retry xavfsiz.
  await client.request("/compose.update", {
    method: "POST",
    body: JSON.stringify({ composeId, env: nextEnv, composeFile }),
  })

  // compose.deploy idempotent EMAS: retry qilinmaydi. Timeout/5xx bo'lsa ham deploy serverda
  // boshlangan bo'lishi mumkin — shuning uchun qayta yubormasdan holatni tekshiramiz.
  const triggeredAt = Date.now()
  writeGithubOutput("deploy_triggered", "true")
  try {
    await client.request("/compose.deploy", {
      method: "POST",
      retry: false,
      body: JSON.stringify({
        composeId,
        title: "GitHub Actions deploy",
        description: `Image ${targetAppImage}`,
      }),
    })
    console.log(`[dokploy] Deploy triggered for ${targetAppImage}`)
  } catch (error) {
    const definitelyRejected =
      error instanceof DokployRequestError && error.status !== undefined && error.status >= 400 && error.status < 500 && error.status !== 408
    if (definitelyRejected) {
      writeGithubOutput("deploy_triggered", "false")
      throw error
    }
    console.warn(
      `[dokploy] compose.deploy javobi noaniq (${errorDetails(error)}). Qayta yuborilmaydi — deployment holati tekshiriladi.`
    )
  }

  const deployment = await waitForDokployDeployment(client, { composeId, triggeredAt, timeoutMs: deployTimeoutMs })
  if (deployment.status === "error" || deployment.status === "timeout") {
    console.error(
      deployment.status === "error"
        ? `[dokploy] Deployment ${deployment.deployment?.deploymentId ?? ""} failed — Dokploy deployment loglarini tekshiring`
        : `[dokploy] Deployment did not finish within ${Math.round(deployTimeoutMs / 1000)}s`
    )
    printRollbackInstructions({ previousImage, targetImage: targetAppImage, composeName })
    process.exit(1)
  }

  const healthy = await verifyHealth(health, triggeredAt)
  if (!healthy) {
    printRollbackInstructions({ previousImage, targetImage: targetAppImage, composeName })
    process.exit(1)
  }

  console.log(`[dokploy] Deploy of ${targetAppImage} verified`)
  writeStepSummary(`- Deploy verified: \`${targetAppImage}\``)
}

const main = verifyHealthOnly ? runVerifyOnly : runSyncAndDeploy

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
