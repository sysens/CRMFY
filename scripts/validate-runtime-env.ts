import "dotenv/config"

type RuntimeProfile = "web" | "worker" | "migrate" | "whatsapp" | "telegram" | "cron"

const profile = (process.argv[2] ?? "web") as RuntimeProfile
const isProduction = process.env.NODE_ENV === "production"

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
  cron: [
    "CRON_SECRET",
  ],
}

// Faqat NODE_ENV=production bo'lganda majburiy (local dev'da default'lar ishlaydi).
const PRODUCTION_REQUIRED_ENV: Record<RuntimeProfile, string[]> = {
  web: ["APP_URL"],
  worker: ["APP_URL"],
  migrate: [],
  whatsapp: [],
  telegram: [],
  cron: [],
}

const OPTIONAL_WARNINGS: Record<RuntimeProfile, string[]> = {
  web: isProduction
    ? [
        "HEALTHCHECK_SECRET",
        "CHANNEL_ENCRYPTION_KEY",
        "WEBFORM_SUBMISSION_SECRET",
        "EMAIL_TRACKING_SECRET",
        "TURNSTILE_SECRET_KEY",
        "CLAMAV_URL",
      ]
    : ["APP_URL"],
  worker: isProduction ? ["CHANNEL_ENCRYPTION_KEY"] : [],
  migrate: [],
  whatsapp: ["WHATSAPP_SERVICE_URL"],
  telegram: ["TELEGRAM_REDIS_PREFIX"],
  cron: ["CRON_TARGET_URL"],
}

// Production'da yoqilgan bo'lsa xavfli flaglar (faqat ogohlantirish).
const UNSAFE_PRODUCTION_FLAGS = [
  "WEBHOOK_ALLOW_INSECURE",
  "REDIS_TLS_INSECURE",
  "LOAD_TEST_ENABLED",
  "LOAD_TESTS_ENABLED",
  "PUBLIC_PAYMENT_TEST_MODE",
  "DEV_RETURN_RESET_TOKEN",
  "ALLOW_RATE_LIMIT_MEMORY_FALLBACK_IN_PRODUCTION",
]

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

const requiredKeys = [...REQUIRED_ENV[profile], ...(isProduction ? PRODUCTION_REQUIRED_ENV[profile] : [])]

const missingRequired = requiredKeys.filter((key) => {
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

if (isProduction && (profile === "web" || profile === "worker")) {
  const appUrl = process.env.APP_URL?.trim() ?? ""
  try {
    const parsed = new URL(appUrl)
    if (parsed.protocol !== "https:") {
      console.warn("[runtime-env] APP_URL production'da https:// bo'lishi kerak (cookie Secure / OAuth callback)")
    }
  } catch {
    console.error("[runtime-env] APP_URL must be an absolute URL (e.g. https://crmfy.uz)")
    process.exit(1)
  }
}

// Formatni tekshirish (faqat qiymat berilgan bo'lsa).
const channelEncryptionKey = process.env.CHANNEL_ENCRYPTION_KEY?.trim()
if (channelEncryptionKey && channelEncryptionKey.length < 32) {
  console.error("[runtime-env] CHANNEL_ENCRYPTION_KEY must be at least 32 characters")
  process.exit(1)
}

const r2PublicDomain = process.env.R2_PUBLIC_DOMAIN?.trim()
if (r2PublicDomain) {
  let r2Protocol: string | null = null
  try {
    r2Protocol = new URL(r2PublicDomain).protocol
  } catch {
    r2Protocol = null
  }
  if (r2Protocol !== "https:") {
    // Attachment URL allowlist R2_PUBLIC_DOMAIN ga tayanadi — noto'g'ri qiymat media'ni buzadi.
    // Ataylab fatal emas: mavjud deploy'larda servislar to'xtab qolmasin, lekin logda ko'rinsin.
    console.error(
      "[runtime-env] R2_PUBLIC_DOMAIN must be an absolute https:// URL (e.g. https://cdn.example.com) — attachment URLs will be rejected"
    )
  }
}

if (isProduction) {
  const enabledUnsafeFlags = UNSAFE_PRODUCTION_FLAGS.filter(
    (key) => process.env[key]?.trim().toLowerCase() === "true"
  )
  if (enabledUnsafeFlags.length > 0) {
    console.warn(
      `[runtime-env] Production'da xavfli flaglar yoqilgan: ${enabledUnsafeFlags.join(", ")} — ataylab qilinganini tekshiring`
    )
  }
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
