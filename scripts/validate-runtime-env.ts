import "dotenv/config"

type RuntimeProfile = "web" | "worker" | "migrate" | "whatsapp" | "telegram"

const profile = (process.argv[2] ?? "web") as RuntimeProfile

const REQUIRED_ENV: Record<RuntimeProfile, string[]> = {
  web: [
    "DATABASE_URL",
    "REDIS_URL",
    "SESSION_SECRET",
    "INTERNAL_SECRET",
    "CRON_SECRET",
    "PUSHER_APP_ID",
    "PUSHER_SECRET",
    "NEXT_PUBLIC_PUSHER_KEY",
    "NEXT_PUBLIC_PUSHER_CLUSTER",
  ],
  worker: [
    "DATABASE_URL",
    "REDIS_URL",
    "INTERNAL_SECRET",
    "CRON_SECRET",
  ],
  migrate: [
    "DATABASE_URL",
    "DIRECT_URL",
  ],
  whatsapp: [
    "DATABASE_URL",
    "INTERNAL_SECRET",
  ],
  telegram: [
    "DATABASE_URL",
    "REDIS_URL",
    "INTERNAL_SECRET",
    "TELEGRAM_API_ID",
    "TELEGRAM_API_HASH",
    "TELEGRAM_ENCRYPTION_KEY",
    "TELEGRAM_SERVICE_API_KEY",
    "R2_ACCOUNT_ID",
    "R2_ACCESS_KEY_ID",
    "R2_SECRET_ACCESS_KEY",
    "R2_BUCKET_NAME",
  ],
}

const OPTIONAL_WARNINGS: Record<RuntimeProfile, string[]> = {
  web: ["APP_URL"],
  worker: [],
  migrate: [],
  whatsapp: ["WHATSAPP_SERVICE_URL"],
  telegram: ["TELEGRAM_REDIS_PREFIX"],
}

function looksLikeNeonUrl(value: string | undefined): boolean {
  return typeof value === "string" && value.toLowerCase().includes("neon.tech")
}

function looksLikePooledNeonUrl(value: string | undefined): boolean {
  if (!value) return false
  try {
    return new URL(value).hostname.toLowerCase().includes("-pooler.")
  } catch {
    return value.toLowerCase().includes("-pooler.")
  }
}

function isRuntimeProfile(value: string): value is RuntimeProfile {
  return value in REQUIRED_ENV
}

if (!isRuntimeProfile(profile)) {
  console.error(
    `[runtime-env] Unknown profile "${profile}". Expected one of: ${Object.keys(REQUIRED_ENV).join(", ")}`
  )
  process.exit(1)
}

const missingRequired = REQUIRED_ENV[profile].filter((key) => {
  const value = process.env[key]
  return typeof value !== "string" || value.trim().length === 0
})

if (missingRequired.length > 0) {
  console.error(
    `[runtime-env] Missing required environment variables for ${profile}: ${missingRequired.join(", ")}`
  )
  process.exit(1)
}

const missingOptional = OPTIONAL_WARNINGS[profile].filter((key) => {
  const value = process.env[key]
  return typeof value !== "string" || value.trim().length === 0
})

if (missingOptional.length > 0) {
  console.warn(
    `[runtime-env] Optional but recommended environment variables for ${profile} are missing: ${missingOptional.join(", ")}`
  )
}

if (profile === "telegram") {
  const apiId = process.env.TELEGRAM_API_ID?.trim() ?? ""
  if (!/^\d+$/.test(apiId)) {
    console.error("[runtime-env] TELEGRAM_API_ID must be a numeric string")
    process.exit(1)
  }
}

if (profile !== "migrate" && looksLikeNeonUrl(process.env.DATABASE_URL) && !looksLikePooledNeonUrl(process.env.DATABASE_URL)) {
  console.warn(
    "[runtime-env] DATABASE_URL Neon direct endpointga o'xshaydi. Runtime servislar uchun pooled host (*-pooler.*.neon.tech) ishlatish tavsiya qilinadi."
  )
}

if (profile === "migrate" && looksLikePooledNeonUrl(process.env.DIRECT_URL)) {
  console.warn(
    "[runtime-env] DIRECT_URL pooled endpointga o'xshaydi. Migration/admin workflow uchun direct Neon endpoint ishlating."
  )
}

console.log(`[runtime-env] ${profile} environment validation passed`)
