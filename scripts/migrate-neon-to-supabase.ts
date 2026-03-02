import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync } from "node:fs"
import path from "node:path"

type Mode = "dump" | "restore" | "all"

function getArgValue(prefix: string): string | undefined {
  const arg = process.argv.find((entry) => entry.startsWith(`${prefix}=`))
  return arg ? arg.slice(prefix.length + 1) : undefined
}

function getMode(): Mode {
  const raw = getArgValue("--mode") ?? "all"
  if (raw === "dump" || raw === "restore" || raw === "all") return raw
  throw new Error(`Unsupported mode: ${raw}. Use --mode=dump|restore|all`)
}

function runCommand(command: string, args: string[]): void {
  const result = spawnSync(command, args, {
    stdio: "inherit",
    shell: process.platform === "win32",
  })

  if (result.error) {
    throw result.error
  }

  if (typeof result.status === "number" && result.status !== 0) {
    throw new Error(`${command} exited with status ${result.status}`)
  }
}

function ensureBinary(binary: string): void {
  const check = spawnSync(binary, ["--version"], {
    stdio: "ignore",
    shell: process.platform === "win32",
  })
  if (check.error || check.status !== 0) {
    throw new Error(
      `${binary} topilmadi. Serverga postgresql-client o'rnating: apt install postgresql-client`
    )
  }
}

function timestamp(): string {
  const date = new Date()
  const yyyy = date.getFullYear()
  const mm = String(date.getMonth() + 1).padStart(2, "0")
  const dd = String(date.getDate()).padStart(2, "0")
  const hh = String(date.getHours()).padStart(2, "0")
  const min = String(date.getMinutes()).padStart(2, "0")
  const ss = String(date.getSeconds()).padStart(2, "0")
  return `${yyyy}${mm}${dd}-${hh}${min}${ss}`
}

function getDumpFilePath(): string {
  const fromArg = getArgValue("--dump-file")
  if (fromArg) return path.resolve(fromArg)
  return path.resolve(process.cwd(), "backups", `crmfy-neon-${timestamp()}.dump`)
}

function getRequiredEnv(name: string, fallbackName?: string): string {
  const fallback = fallbackName ? process.env[fallbackName] : undefined
  const value = process.env[name] || fallback
  if (!value) {
    const message = fallbackName
      ? `${name} (yoki ${fallbackName}) env topilmadi`
      : `${name} env topilmadi`
    throw new Error(message)
  }
  return value
}

function dumpFromNeon(sourceUrl: string, dumpFilePath: string): void {
  ensureBinary("pg_dump")

  const dumpDir = path.dirname(dumpFilePath)
  if (!existsSync(dumpDir)) {
    mkdirSync(dumpDir, { recursive: true })
  }

  console.log(`\n[1/2] Neon'dan dump olinmoqda: ${dumpFilePath}`)
  runCommand("pg_dump", [
    "--format=custom",
    "--no-owner",
    "--no-privileges",
    "--clean",
    "--if-exists",
    sourceUrl,
    "-f",
    dumpFilePath,
  ])
}

function restoreToSupabase(targetUrl: string, dumpFilePath: string): void {
  ensureBinary("pg_restore")

  if (!existsSync(dumpFilePath)) {
    throw new Error(`Dump fayl topilmadi: ${dumpFilePath}`)
  }

  console.log(`\n[2/2] Supabase'ga restore qilinmoqda: ${dumpFilePath}`)
  runCommand("pg_restore", [
    "--no-owner",
    "--no-privileges",
    "--clean",
    "--if-exists",
    `--dbname=${targetUrl}`,
    dumpFilePath,
  ])
}

async function main(): Promise<void> {
  const mode = getMode()
  const yes = process.argv.includes("--yes")
  const dumpFilePath = getDumpFilePath()

  const shouldDump = mode === "dump" || mode === "all"
  const shouldRestore = mode === "restore" || mode === "all"

  const sourceUrl = shouldDump
    ? getRequiredEnv("NEON_DIRECT_URL", "SOURCE_DATABASE_URL")
    : null
  const targetUrl = shouldRestore
    ? getRequiredEnv("SUPABASE_DIRECT_URL", "TARGET_DATABASE_URL")
    : null

  if (shouldRestore && !yes) {
    throw new Error(
      "Restore destructive amallarni bajaradi. Davom etish uchun --yes flag qo'shing."
    )
  }

  console.log("Mode:", mode)
  console.log("Dump file:", dumpFilePath)

  if (shouldDump && sourceUrl) {
    dumpFromNeon(sourceUrl, dumpFilePath)
  }

  if (shouldRestore && targetUrl) {
    restoreToSupabase(targetUrl, dumpFilePath)
  }

  console.log("\nTayyor.")
  console.log("Keyingi qadam: bun run scripts/verify-db-cutover.ts")
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error)
  console.error("\nXatolik:", message)
  process.exit(1)
})
