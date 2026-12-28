import { loadEnvConfig } from "@next/env"

loadEnvConfig(process.cwd())

function buildE2EDatabaseUrl(baseUrl?: string): string {
  const fallbackUrl = "postgresql://postgres:postgres@127.0.0.1:5432/postgres?schema=public"
  const resolved = new URL(baseUrl || fallbackUrl)
  resolved.searchParams.set("schema", "e2e")
  return resolved.toString()
}

process.env.DATABASE_URL =
  process.env.E2E_DATABASE_URL || buildE2EDatabaseUrl(process.env.DATABASE_URL)
process.env.DIRECT_URL =
  process.env.E2E_DIRECT_URL ||
  buildE2EDatabaseUrl(process.env.DIRECT_URL || process.env.E2E_DATABASE_URL || process.env.DATABASE_URL)

async function main(): Promise<void> {
  const [{ ensureAdminFixture }] = await Promise.all([
    import("./lib/create-admin-fixture"),
  ])

  // E2E schema vaqtinchalik: ADMIN_EMAIL/ADMIN_PASSWORD berilmasa test-only
  // email va random parol ishlatiladi (E2E sessiya cookie orqali kiradi).
  await ensureAdminFixture({ allowEphemeralDefaults: true })
}

if (import.meta.main) {
  void main().catch((error: unknown) => {
    console.error(error)
    process.exit(1)
  })
}
