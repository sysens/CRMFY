// Check Telegram accounts in database
import { PrismaClient } from '@prisma/client'
import { createPgAdapter } from '../lib/server/db/adapter'

const prisma = new PrismaClient({ adapter: createPgAdapter(process.env.DATABASE_URL) })

interface TelegramCredentials {
  phone?: string
  username?: string
}

interface TelegramAccountRow {
  id: string
  name: string | null
  status: string
  externalId: string | null
  createdAt: Date
  credentials: unknown
  workspace: {
    id: string
    name: string
  }
}

async function main() {
  console.log('🔍 Checking Telegram accounts...\n')

  const accounts = (await prisma.channelAccount.findMany({
    where: {
      provider: 'telegram'
    },
    include: {
      workspace: {
        select: {
          id: true,
          name: true
        }
      }
    }
  })) as TelegramAccountRow[]

  console.log(`Found ${accounts.length} Telegram account(s)\n`)

  if (accounts.length === 0) {
    console.log('❌ No Telegram accounts found in database')
    console.log('\nTo add a Telegram account:')
    console.log('1. Go to Settings → Integrations → Telegram')
    console.log('2. Click "Connect Telegram"')
    console.log('3. Scan QR code or enter phone code')
    console.log('4. Complete authentication')
  } else {
    accounts.forEach((acc: TelegramAccountRow, idx: number) => {
        const creds = acc.credentials as TelegramCredentials | null
      console.log(`${idx + 1}. Account:`)
      console.log(`   ID: ${acc.id}`)
      console.log(`   Name: ${acc.name}`)
      console.log(`   Phone: ${creds?.phone || 'N/A'}`)
      console.log(`   Username: ${creds?.username || 'N/A'}`)
      console.log(`   Status: ${acc.status}`)
      console.log(`   Is Active: ${acc.status === 'active' ? '✅ Active' : '❌ Inactive'}`)
      console.log(`   Workspace: ${acc.workspace.name} (${acc.workspace.id})`)
      console.log(`   External ID: ${acc.externalId || 'N/A'}`)
      console.log(`   Created: ${acc.createdAt}`)
      console.log(`   Credentials:`, JSON.stringify(creds, null, 2))
      console.log()
    })
  }

  console.log('✅ Check complete!')
}

main()
  .catch((e) => {
    console.error('❌ Error:', e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
