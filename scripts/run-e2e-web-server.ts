import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"

function getDefinedEnv(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string"
    )
  )
}

const env = getDefinedEnv()
const distDir = env.NEXT_DIST_DIR || ".next-e2e"
const nextEnvPath = resolve(process.cwd(), "next-env.d.ts")
const originalNextEnvContent = existsSync(nextEnvPath) ? readFileSync(nextEnvPath, "utf8") : null
const fallbackNextEnvContent = `/// <reference types="next" />
/// <reference types="next/image-types/global" />
/// <reference types="next/navigation-types/compat/navigation" />

// NOTE: This file should not be edited
// see https://nextjs.org/docs/app/api-reference/config/typescript for more information.
`

function restoreCanonicalNextEnv(): void {
  writeFileSync(nextEnvPath, originalNextEnvContent ?? fallbackNextEnvContent)
}

rmSync(distDir, { recursive: true, force: true })
restoreCanonicalNextEnv()

const buildProcess = Bun.spawn(["bun", "run", "build"], {
  env,
  stdout: "inherit",
  stderr: "inherit",
})

const buildExitCode = await buildProcess.exited
if (buildExitCode !== 0) {
  process.exit(buildExitCode)
}

restoreCanonicalNextEnv()

const startProcess = Bun.spawn(["bun", "run", "start", "--", "--port", "3000"], {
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
process.exit(startExitCode)
