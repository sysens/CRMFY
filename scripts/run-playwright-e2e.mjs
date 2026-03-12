import { spawn } from "node:child_process"
import { resolve } from "node:path"
import { cleanupGeneratedNextFiles } from "./cleanup-next-generated-files.mjs"

const playwrightArgs = process.argv.slice(2)
const playwrightCliPath = resolve(process.cwd(), "node_modules", "playwright", "cli.js")

function buildE2EDatabaseUrl(baseUrl) {
  const fallbackUrl = "postgresql://postgres:postgres@127.0.0.1:5432/crmfy?schema=public"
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
