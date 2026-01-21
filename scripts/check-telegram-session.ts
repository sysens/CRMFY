// Check Telegram session encryption format
import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

async function main() {
  console.log('🔍 Checking Telegram session encryption...\n')

  const accounts = await prisma.channelAccount.findMany({
    where: {
      provider: 'telegram'
    },
    include: {
      telegramSession: true
    }
  })

  console.log(`Found ${accounts.length} Telegram account(s)\n`)

  for (const acc of accounts) {
    console.log(`Account ID: ${acc.id}`)
    console.log(`Status: ${acc.status}`)
    
    if (acc.telegramSession) {
      const sessionString = acc.telegramSession.sessionString
      console.log(`Session String Length: ${sessionString.length}`)
      console.log(`Session String Format: ${sessionString.substring(0, 50)}...`)
      
      // Check format
      const parts = sessionString.split(':')
      console.log(`Parts count: ${parts.length}`)
      
      if (parts.length === 4 && parts[0]?.startsWith('v')) {
        console.log(`Format: v${parts[0].substring(1)} (versioned)`)
        console.log(`IV length: ${parts[1]?.length}`)
        console.log(`Tag length: ${parts[2]?.length}`)
        console.log(`Data length: ${parts[3]?.length}`)
      } else if (parts.length === 3) {
        console.log(`Format: Old format (3 parts)`)
        console.log(`IV length: ${parts[0]?.length}`)
        console.log(`Tag length: ${parts[1]?.length}`)
        console.log(`Data length: ${parts[2]?.length}`)
      } else {
        console.log(`Format: Unknown or unencrypted`)
      }
    } else {
      console.log('No telegramSession found')
    }
    console.log()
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
