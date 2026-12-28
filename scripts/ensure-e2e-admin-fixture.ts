import { loadEnvConfig } from "@next/env"

import { buildE2EDatabaseUrl } from "./lib/e2e-database-url.mjs"

loadEnvConfig(process.cwd())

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
