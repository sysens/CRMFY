// Check if Telegram sessions are still valid
import { PrismaClient } from '@prisma/client'
import { Redis } from 'ioredis'
import { createPgAdapter } from '../lib/server/db/adapter'

const prisma = new PrismaClient({ adapter: createPgAdapter(process.env.DATABASE_URL) })

const allowInsecureTls = process.env.REDIS_TLS_INSECURE === "true"
const REDIS_URL = process.env.REDIS_URL
if (!REDIS_URL) {
  throw new Error("REDIS_URL is required")
}
const TELEGRAM_REDIS_PREFIX = process.env.TELEGRAM_REDIS_PREFIX ?? ""
const withTelegramPrefix = (key: string) => `${TELEGRAM_REDIS_PREFIX}${key}`

const redis = new Redis(REDIS_URL, {
  tls: REDIS_URL.startsWith("rediss://")
    ? { rejectUnauthorized: !allowInsecureTls }
    : undefined
})

async function main() {
  console.log('🔍 Checking Telegram session validity...\n')

  const sessions = await prisma.telegramSession.findMany({
    where: {
      status: { in: ['active', 'connected'] }
    },
    include: {
      channelAccount: true
    }
  })

  console.log(`Found ${sessions.length} active session(s)\n`)

  for (const session of sessions) {
    console.log(`📱 Checking: ${session.channelAccount.name} (${session.channelAccountId})`)
    
    const requestId = `validity-check-${Date.now()}`
    
    // Subscribe to response
    const subscriber = redis.duplicate()
    
    const responsePromise = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        subscriber.unsubscribe(withTelegramPrefix('telegram:user-info'))
        subscriber.quit()
        reject(new Error('Timeout - no response from telegram-service'))
      }, 15000)

      subscriber.subscribe(withTelegramPrefix('telegram:user-info'), (err) => {
        if (err) {
          clearTimeout(timeout)
          reject(err)
        }
      })

      subscriber.on('message', (channel, message) => {
        if (channel === withTelegramPrefix('telegram:user-info')) {
          try {
            const data = JSON.parse(message)
            if (data.requestId === requestId) {
              clearTimeout(timeout)
              subscriber.unsubscribe(withTelegramPrefix('telegram:user-info'))
              subscriber.quit()
              resolve(data)
            }
          } catch {
            // Ignore
          }
        }
      })
    })

    // Request user info
    await redis.publish(withTelegramPrefix('telegram:get-me'), JSON.stringify({
      channelAccountId: session.channelAccountId,
      requestId
    }))

      interface ValidityResponse {
        success: boolean
        user?: { firstName: string; username: string }
        error?: string
      }
      try {
        const response = await responsePromise as ValidityResponse
      
      if (response.success && response.user) {
        console.log(`   ✅ Session is valid`)
        console.log(`   User: ${response.user.firstName} (@${response.user.username})`)
      } else {
        console.log(`   ❌ Session is INVALID: ${response.error}`)
        console.log(`   🔄 Marking as disconnected...`)
        
        await prisma.channelAccount.update({
          where: { id: session.channelAccountId },
          data: { status: 'disconnected' }
        })
        
        await prisma.telegramSession.update({
          where: { channelAccountId: session.channelAccountId },
          data: { status: 'disconnected' }
        })
        
        console.log(`   ✅ Marked as disconnected`)
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      console.log(`   ❌ Failed to check: ${message}`)
      console.log(`   ⚠️  This might mean telegram-service is not running or session is invalid`)
      console.log(`   🔄 Marking as disconnected...`)
      
      await prisma.channelAccount.update({
        where: { id: session.channelAccountId },
        data: { status: 'disconnected' }
      })
      
      await prisma.telegramSession.update({
        where: { channelAccountId: session.channelAccountId },
        data: { status: 'disconnected' }
      })
      
      console.log(`   ✅ Marked as disconnected`)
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
    await redis.quit()
    await prisma.$disconnect()
  })
