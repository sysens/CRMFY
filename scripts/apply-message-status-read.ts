/**
 * MessageStatus enum ga 'read' qo'shish (reset ishlatmasdan).
 * 1) Neon DB da ALTER TYPE bajaradi
 * 2) Migration ni "applied" deb belgilaydi
 * 3) Prisma client ni yangilaydi
 *
 * Ishga tushirish: bun run scripts/apply-message-status-read.ts
 */

import { neon } from '@neondatabase/serverless'
import { config } from 'dotenv'
import { execSync } from 'child_process'

config()

const DATABASE_URL = process.env.DATABASE_URL || process.env.DIRECT_URL
if (!DATABASE_URL) {
  console.error('Xato: .env da DATABASE_URL yoki DIRECT_URL bo\'lishi kerak.')
  process.exit(1)
}

const sql = neon(DATABASE_URL)

async function main() {
  console.log('1/3 Neon DB da MessageStatus ga "read" qo\'shilmoqda...')
  try {
    await sql.query('ALTER TYPE "MessageStatus" ADD VALUE \'read\'')
    console.log('   OK.')
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    if (msg.includes('already exists') || msg.includes('duplicate')) {
      console.log('   "read" allaqachon mavjud, davom etilmoqda.')
    } else {
      console.error('   Xato:', msg)
      process.exit(1)
    }
  }

  console.log('2/3 Migration "applied" deb belgilanmoqda...')
  execSync('bunx prisma migrate resolve --applied 20260129120000_add_message_status_read --schema=prisma/schema', {
    stdio: 'inherit',
    env: process.env,
  })
  console.log('   OK.')

  console.log('3/3 Prisma client yangilanmoqda...')
  execSync('bun run prisma:generate', {
    stdio: 'inherit',
    env: process.env,
  })
  console.log('   OK.')
  console.log('Tugadi.')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
