import { spawn } from "node:child_process"
import { resolve } from "node:path"
import { cleanupGeneratedNextFiles } from "./cleanup-next-generated-files.mjs"

const playwrightArgs = process.argv.slice(2).filter((arg) => arg !== "--")
const playwrightCliPath = resolve(process.cwd(), "node_modules", "playwright", "cli.js")

function buildE2EDatabaseUrl(baseUrl) {
  const fallbackUrl = "postgresql://postgres:postgres@127.0.0.1:5432/postgres?schema=public"
  const resolved = new URL(baseUrl || fallbackUrl)
  resolved.searchParams.set("schema", "e2e")
  return resolved.toString()
}

const env = { ...process.env }
env.E2E_DATABASE_URL = env.E2E_DATABASE_URL || buildE2EDatabaseUrl(env.DATABASE_URL)
env.E2E_DIRECT_URL =
  env.E2E_DIRECT_URL || buildE2EDatabaseUrl(env.DIRECT_URL || env.E2E_DATABASE_URL || env.DATABASE_URL)
env.DATABASE_URL = env.E2E_DATABASE_URL
env.DIRECT_URL = env.E2E_DIRECT_URL
env.E2E_MIGRATE_ON_BOOT = "0"

function runCommand(command, args, childEnv) {
  return new Promise((resolveProcess, rejectProcess) => {
    const child = spawn(command, args, {
      cwd: process.cwd(),
      env: childEnv,
      stdio: "inherit",
    })

    child.on("exit", (code) => {
      if (code === 0) {
        resolveProcess(undefined)
        return
      }
      rejectProcess(new Error(`${command} ${args.join(" ")} exited with code ${code ?? 1}`))
    })

    child.on("error", rejectProcess)
  })
}

async function ensureAuthState() {
  await runCommand("bun", ["run", "migrate:deploy"], env)
  await runCommand("bunx", ["tsx", "scripts/generate-e2e-auth-state.ts"], env)
}

async function main() {
  await ensureAuthState()

  const playwrightProcess = spawn(process.execPath, [playwrightCliPath, "test", ...playwrightArgs], {
    cwd: process.cwd(),
    env,
    stdio: "inherit",
  })

  playwrightProcess.on("exit", (code) => {
    cleanupGeneratedNextFiles()
    process.exit(code ?? 1)
  })

  playwrightProcess.on("error", (error) => {
    cleanupGeneratedNextFiles()
    throw error
  })
}

main().catch((error) => {
  cleanupGeneratedNextFiles()
  throw error
})
