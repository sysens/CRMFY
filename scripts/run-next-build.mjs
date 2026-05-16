import { spawn, spawnSync } from "node:child_process"
import { pathToFileURL } from "node:url"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

/**
 * Build paytida Sentry release'ni avtomatik aniqlash:
 * GITHUB_SHA → git rev-parse → "unknown" tartibida.
 *
 * Bu qiymat client va server bundle'larga `process.env.SENTRY_RELEASE` va
 * `NEXT_PUBLIC_SENTRY_RELEASE` orqali kiritiladi. Sentry dashboard'da har
 * deploy uchun alohida release ko'rinadi, regression tracking ishlaydi.
 *
 * Foydalanuvchi env'da o'zining qiymatini bersa, biz unga tegmaymiz.
 */
function ensureSentryReleaseEnv() {
  if (process.env.SENTRY_RELEASE && process.env.SENTRY_RELEASE.trim().length > 0) {
    if (!process.env.NEXT_PUBLIC_SENTRY_RELEASE) {
      process.env.NEXT_PUBLIC_SENTRY_RELEASE = process.env.SENTRY_RELEASE
    }
    return
  }

  const fromCi = process.env.GITHUB_SHA || process.env.COMMIT_SHA
  let release = fromCi?.trim() || ""

  if (!release) {
    try {
      const result = spawnSync("git", ["rev-parse", "--short", "HEAD"], {
        cwd: process.cwd(),
        encoding: "utf8",
      })
      if (result.status === 0) {
        release = result.stdout.trim()
      }
    } catch {
      // git mavjud emas yoki worktree git emas — release bo'sh qoldiriladi
    }
  }

  if (!release) return

  process.env.SENTRY_RELEASE = release
  if (!process.env.NEXT_PUBLIC_SENTRY_RELEASE) {
    process.env.NEXT_PUBLIC_SENTRY_RELEASE = release
  }
  console.log(`[build] Sentry release: ${release}`)
}

ensureSentryReleaseEnv()

const nextCliPath = resolve(process.cwd(), "node_modules", "next", "dist", "bin", "next")
const forwardedArgs = process.argv.slice(2)
const hasExplicitBundlerFlag = forwardedArgs.some(
  (arg) => arg === "--webpack" || arg === "--turbo" || arg === "--turbopack"
)
const shouldUseWebpack =
  process.env.NEXT_FORCE_WEBPACK === "1" ||
  process.env.NEXT_BUILD_ENGINE === "webpack" ||
  process.env.NEXT_DISABLE_TURBOPACK === "1"
const bundlerArgs = hasExplicitBundlerFlag ? [] : shouldUseWebpack ? ["--webpack"] : ["--turbopack"]
const nextArgs = ["build", ...bundlerArgs, ...forwardedArgs]
const buildHeapMb = process.env.NEXT_BUILD_HEAP_MB ?? "6144"

if (process.env.CRMFY_NEXT_BUILD_REEXEC !== "1") {
  const currentScriptPath = fileURLToPath(import.meta.url)
  const child = spawn(
    process.execPath,
    [`--max-old-space-size=${buildHeapMb}`, currentScriptPath, ...process.argv.slice(2)],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        CRMFY_NEXT_BUILD_REEXEC: "1",
        ...(shouldUseWebpack ? {} : { NEXT_DISABLE_TURBOPACK: "0" }),
      },
      stdio: "inherit",
    }
  )

  child.on("exit", (code) => {
    process.exit(code ?? 1)
  })

  child.on("error", (error) => {
    throw error
  })
} else {
  const nextCliUrl = pathToFileURL(nextCliPath).href
  process.argv = [process.execPath, nextCliPath, ...nextArgs]
  await import(nextCliUrl)
}
