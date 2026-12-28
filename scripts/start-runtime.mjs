import "dotenv/config"

import { spawn } from "node:child_process"
import { resolve } from "node:path"

const REQUIRED_WEB_ENV = [
  "DATABASE_URL",
  "REDIS_URL",
  "SESSION_SECRET",
  "INTERNAL_SECRET",
  "CRON_SECRET",
  "PUSHER_APP_ID",
  "PUSHER_SECRET",
  "NEXT_PUBLIC_PUSHER_KEY",
  "NEXT_PUBLIC_PUSHER_CLUSTER",
]

const isProduction = process.env.NODE_ENV === "production"
// APP_URL production'da majburiy (havolalar, OAuth callback, cookie). Dev'da faqat ogohlantirish.
const PRODUCTION_REQUIRED_WEB_ENV = ["APP_URL"]
const OPTIONAL_WEB_ENV = isProduction ? ["HEALTHCHECK_SECRET", "CHANNEL_ENCRYPTION_KEY"] : ["APP_URL"]

function validateWebRuntimeEnv() {
  const requiredKeys = [...REQUIRED_WEB_ENV, ...(isProduction ? PRODUCTION_REQUIRED_WEB_ENV : [])]
  const missingRequired = requiredKeys.filter((key) => {
    const value = process.env[key]
    return typeof value !== "string" || value.trim().length === 0
  })

  if (missingRequired.length > 0) {
    console.error(
      `[runtime-env] Missing required environment variables for web: ${missingRequired.join(", ")}`
    )
    process.exit(1)
  }

  const missingOptional = OPTIONAL_WEB_ENV.filter((key) => {
    const value = process.env[key]
    return typeof value !== "string" || value.trim().length === 0
  })

  if (missingOptional.length > 0) {
    console.warn(
      `[runtime-env] Optional but recommended environment variables for web are missing: ${missingOptional.join(", ")}`
    )
  }

  const channelEncryptionKey = process.env.CHANNEL_ENCRYPTION_KEY?.trim()
  if (channelEncryptionKey && channelEncryptionKey.length < 32) {
    console.error("[runtime-env] CHANNEL_ENCRYPTION_KEY must be at least 32 characters")
    process.exit(1)
  }

  const r2PublicDomain = process.env.R2_PUBLIC_DOMAIN?.trim()
  if (r2PublicDomain && !/^https:\/\/[^/\s]+/i.test(r2PublicDomain)) {
    console.error(
      "[runtime-env] R2_PUBLIC_DOMAIN must be an absolute https:// URL (e.g. https://cdn.example.com) — attachment URLs will be rejected"
    )
  }

  console.log("[runtime-env] web environment validation passed")
}

function startNextServer() {
  const nextCliPath = resolve(process.cwd(), "node_modules", "next", "dist", "bin", "next")
  const child = spawn(process.execPath, [nextCliPath, "start"], {
    cwd: process.cwd(),
    env: process.env,
    stdio: "inherit",
  })

  const forwardSignal = (signal) => {
    if (!child.killed) {
      child.kill(signal)
    }
  }

  process.on("SIGINT", forwardSignal)
  process.on("SIGTERM", forwardSignal)

  child.on("exit", (code, signal) => {
    process.off("SIGINT", forwardSignal)
    process.off("SIGTERM", forwardSignal)

    if (signal) {
      process.kill(process.pid, signal)
      return
    }

    process.exit(code ?? 1)
  })

  child.on("error", (error) => {
    throw error
  })
}

validateWebRuntimeEnv()
startNextServer()
