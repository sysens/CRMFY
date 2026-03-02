/**
 * "Modified after applied" ni reset qilmasdan tuzatish.
 * Bazadagi _prisma_migrations jadvalidagi checksumlarni
 * hozirgi migration.sql fayllariga moslashtiradi (SHA256).
 *
 * Ishga tushirish: bun run scripts/fix-prisma-migration-checksums.ts
 * Keyin: bunx prisma migrate dev --schema=prisma/schema
 *
 * Eslatma: Drift bo'lsa, migrate dev baribir reset talab qilishi mumkin.
 */

import { createHash } from 'crypto'
import { readFileSync } from 'fs'
import { join } from 'path'
import { config } from 'dotenv'
import { neon } from '@neondatabase/serverless'

config()

const DATABASE_URL = process.env.DATABASE_URL ?? process.env.DIRECT_URL
if (!DATABASE_URL) {
  console.error("Xato: .env da DATABASE_URL yoki DIRECT_URL bo'lishi kerak.")
  process.exit(1)
}

const MIGRATIONS_DIR = join(process.cwd(), 'prisma', 'schema', 'migrations')

const MIGRATIONS_TO_FIX = [
  '20251213145222_add_webhook_log_sse_sentry',
  '20251213195043_add_telegram_session',
] as const

function sha256Hex(content: string): string {
  const normalized = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  return createHash('sha256').update(normalized, 'utf8').digest('hex')
}

async function main() {
  const url = DATABASE_URL
  if (!url) {
    console.error("Xato: .env da DATABASE_URL yoki DIRECT_URL bo'lishi kerak.")
    process.exit(1)
  }
  const sql = neon(url)

  for (const migrationName of MIGRATIONS_TO_FIX) {
    const filePath = join(MIGRATIONS_DIR, migrationName, 'migration.sql')
    let content: string
    try {
      content = readFileSync(filePath, 'utf8')
    } catch (e) {
      console.error(`Fayl topilmadi: ${filePath}`, e)
      process.exit(1)
    }

    const checksum = sha256Hex(content)
    console.log(`${migrationName}: checksum yangilanmoqda...`)

    try {
      await sql.query(
        `UPDATE "_prisma_migrations" SET checksum = $1 WHERE migration_name = $2`,
        [checksum, migrationName]
      )
      console.log(`   OK (checksum: ${checksum.slice(0, 16)}...)`)
    } catch (e) {
      console.error(`   Xato:`, e)
      process.exit(1)
    }
  }

  console.log('Tugadi. Endi ishlating: bunx prisma migrate dev --schema=prisma/schema')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
