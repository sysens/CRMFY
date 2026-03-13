import { cleanupGeneratedNextFiles } from "./cleanup-next-generated-files"

async function runCommand(command: string[]): Promise<number> {
  const child = Bun.spawn(command, {
    cwd: process.cwd(),
    env: process.env,
    stdout: "inherit",
    stderr: "inherit",
  })

  return await child.exited
}

const playwrightArgs = process.argv.slice(2)

function buildE2EDatabaseUrl(baseUrl?: string): string {
  const fallbackUrl = "postgresql://postgres:postgres@127.0.0.1:5432/postgres?schema=public"
  const resolved = new URL(baseUrl || fallbackUrl)
  resolved.searchParams.set("schema", "e2e")
  return resolved.toString()
}

process.env.E2E_DATABASE_URL =
  process.env.E2E_DATABASE_URL || buildE2EDatabaseUrl(process.env.DATABASE_URL)
process.env.E2E_DIRECT_URL =
  process.env.E2E_DIRECT_URL ||
  buildE2EDatabaseUrl(process.env.DIRECT_URL || process.env.E2E_DATABASE_URL || process.env.DATABASE_URL)
process.env.DATABASE_URL = process.env.E2E_DATABASE_URL
process.env.DIRECT_URL = process.env.E2E_DIRECT_URL

try {
  const exitCode = await runCommand(["bunx", "playwright", "test", ...playwrightArgs])
  cleanupGeneratedNextFiles()
  process.exit(exitCode)
} catch (error) {
  cleanupGeneratedNextFiles()
  throw error
}
