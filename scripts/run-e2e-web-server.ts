import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { resolve } from "node:path"

function getDefinedEnv(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string"
    )
  )
}

const env = getDefinedEnv()
const distDir =
  env.NEXT_DIST_DIR && env.NEXT_DIST_DIR.trim().length > 0
    ? env.NEXT_DIST_DIR
    : `.next-e2e-local-${process.pid}`

function buildE2EDatabaseUrl(baseUrl?: string): string {
  const fallbackUrl = "postgresql://postgres:postgres@127.0.0.1:5432/postgres?schema=public"
  const resolved = new URL(baseUrl || fallbackUrl)
  resolved.searchParams.set("schema", "e2e")
  return resolved.toString()
}

env.E2E_DATABASE_URL = env.E2E_DATABASE_URL || buildE2EDatabaseUrl(env.DATABASE_URL)
env.E2E_DIRECT_URL =
  env.E2E_DIRECT_URL || buildE2EDatabaseUrl(env.DIRECT_URL || env.E2E_DATABASE_URL || env.DATABASE_URL)
env.DATABASE_URL = env.E2E_DATABASE_URL
env.DIRECT_URL = env.E2E_DIRECT_URL
env.NEXT_DIST_DIR = distDir

async function runCommand(command: string[]): Promise<void> {
  const child = Bun.spawn(command, {
    env,
    stdout: "inherit",
    stderr: "inherit",
  })
  const exitCode = await child.exited
  if (exitCode !== 0) {
    process.exit(exitCode)
  }
}

const restorableFiles = [
  path.resolve(process.cwd(), "next-env.d.ts"),
  path.resolve(process.cwd(), "tsconfig.json"),
] as const

const originalFileContents = new Map<string, string | null>(
  restorableFiles.map((filePath) => [
    filePath,
    existsSync(filePath) ? readFileSync(filePath, "utf8") : null,
  ])
)

function restoreGeneratedProjectFiles(): void {
  for (const [filePath, originalContents] of originalFileContents.entries()) {
    if (originalContents !== null) {
      writeFileSync(filePath, originalContents, "utf8")
    }
  }
}

function cleanupDistDir(): void {
  rmSync(distDir, { recursive: true, force: true })
}

if (env.E2E_TEST_MODE === "1" && env.E2E_MIGRATE_ON_BOOT === "1") {
  await runCommand(["bun", "run", "migrate:deploy"])
}

cleanupDistDir()

try {
  await runCommand(["bun", "run", "build"])

  const nextCliPath = resolve(process.cwd(), "node_modules", "next", "dist", "bin", "next")
  const startProcess = Bun.spawn([process.execPath, nextCliPath, "start", "--port", "3000"], {
    env,
    stdout: "inherit",
    stderr: "inherit",
  })

  function forwardSignal(signal: NodeJS.Signals): void {
    if (!startProcess.killed) {
      startProcess.kill(signal)
    }
  }

  process.on("SIGINT", () => forwardSignal("SIGINT"))
  process.on("SIGTERM", () => forwardSignal("SIGTERM"))

  const startExitCode = await startProcess.exited
  restoreGeneratedProjectFiles()
  cleanupDistDir()
  process.exit(startExitCode)
} catch (error) {
  restoreGeneratedProjectFiles()
  cleanupDistDir()
  throw error
}
