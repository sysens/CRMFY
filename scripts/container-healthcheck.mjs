#!/usr/bin/env node
/**
 * Role-aware container healthcheck (Dockerfile HEALTHCHECK va docker-compose healthcheck).
 *
 *   node scripts/container-healthcheck.mjs [role]
 *
 * role: argv[2] || CRMFY_PROCESS_ROLE || "web"
 *   web       → GET http://127.0.0.1:$PORT/healthz      (default port 3000)
 *   whatsapp  → GET http://127.0.0.1:$PORT/health       (default port 3001)
 *   telegram  → GET http://127.0.0.1:$PORT/ready        (default port 3002)
 *   worker    → heartbeat fayli yangi (scripts/run-worker.ts yozadi)
 *   cron      → heartbeat fayli yangi (scripts/cron-runner.mjs yozadi)
 *   migrate   → har doim healthy (one-shot)
 *
 * CRMFY_HEARTBEAT_MAX_AGE_MS — heartbeat uchun ruxsat etilgan maksimal yosh (default 120000).
 * Exit code: 0 = healthy, 1 = unhealthy.
 */
import { readHeartbeatAgeMs, resolveHeartbeatPath } from "./lib/heartbeat.mjs"

const HTTP_TARGETS = {
  web: { defaultPort: 3000, path: "/healthz" },
  whatsapp: { defaultPort: 3001, path: "/health" },
  telegram: { defaultPort: 3002, path: "/ready" },
}
const HEARTBEAT_ROLES = new Set(["worker", "cron"])
const HTTP_TIMEOUT_MS = 5_000

function fail(message) {
  console.error(`[healthcheck] ${message}`)
  process.exit(1)
}

async function checkHttp(role) {
  const target = HTTP_TARGETS[role]
  const port = Number.parseInt(process.env.PORT ?? "", 10) || target.defaultPort
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), HTTP_TIMEOUT_MS)
  try {
    const response = await fetch(`http://127.0.0.1:${port}${target.path}`, {
      signal: controller.signal,
      headers: { "user-agent": "crmfy-healthcheck/1.0" },
    })
    if (!response.ok) fail(`${role}: ${target.path} returned ${response.status}`)
  } catch (error) {
    fail(`${role}: ${target.path} request failed: ${error instanceof Error ? error.message : String(error)}`)
  } finally {
    clearTimeout(timer)
  }
}

function checkHeartbeat(role) {
  const maxAgeMs = Number.parseInt(process.env.CRMFY_HEARTBEAT_MAX_AGE_MS ?? "", 10) || 120_000
  const filePath = resolveHeartbeatPath(role)
  const ageMs = readHeartbeatAgeMs(filePath)
  if (ageMs === null) fail(`${role}: heartbeat file not found (${filePath})`)
  if (ageMs > maxAgeMs) fail(`${role}: heartbeat is stale (${Math.round(ageMs / 1000)}s > ${Math.round(maxAgeMs / 1000)}s)`)
}

const role = (process.argv[2] || process.env.CRMFY_PROCESS_ROLE || "web").trim().toLowerCase()

if (role === "migrate") {
  process.exit(0)
} else if (HTTP_TARGETS[role]) {
  await checkHttp(role)
} else if (HEARTBEAT_ROLES.has(role)) {
  checkHeartbeat(role)
} else {
  fail(`unknown role "${role}"`)
}

process.exit(0)
