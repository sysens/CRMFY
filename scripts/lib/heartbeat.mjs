/**
 * Event-loop heartbeat fayli (container healthcheck uchun).
 *
 * Process har `intervalMs` da faylga joriy vaqtni yozadi. Healthcheck
 * (`scripts/container-healthcheck.mjs`) fayl yangilanmay qolganini ko'rsa
 * container `unhealthy` bo'ladi — bu event loop bloklanib qolgan yoki process
 * osilib qolganini bildiradi. Timer `unref()` qilingan: process'ni tirik ushlab turmaydi.
 */
import { mkdirSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

export const DEFAULT_HEARTBEAT_INTERVAL_MS = 15_000

export function resolveHeartbeatPath(role, env = process.env) {
  const explicit = env.CRMFY_HEARTBEAT_FILE?.trim()
  if (explicit) return explicit
  return join(tmpdir(), `crmfy-${role}.heartbeat`)
}

export function writeHeartbeat(filePath, now = Date.now()) {
  try {
    mkdirSync(dirname(filePath), { recursive: true })
    writeFileSync(filePath, `${now}\n`, "utf8")
    return true
  } catch {
    return false
  }
}

/** Heartbeat yoshini (ms) qaytaradi; fayl bo'lmasa null. */
export function readHeartbeatAgeMs(filePath, now = Date.now()) {
  try {
    return Math.max(0, now - statSync(filePath).mtimeMs)
  } catch {
    return null
  }
}

export function startHeartbeat(role, options = {}) {
  const filePath = resolveHeartbeatPath(role, options.env)
  const intervalMs = options.intervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS
  writeHeartbeat(filePath)
  const timer = setInterval(() => writeHeartbeat(filePath), intervalMs)
  timer.unref?.()
  return {
    filePath,
    stop() {
      clearInterval(timer)
    },
  }
}
