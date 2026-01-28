// Clear Redis cache
import Redis from 'ioredis'
import * as dotenv from 'dotenv'

dotenv.config()

const redis = new Redis(process.env.REDIS_URL!, {
  maxRetriesPerRequest: 3,
  lazyConnect: true,
  tls: process.env.REDIS_URL?.startsWith('rediss://') ? {
    rejectUnauthorized: process.env.REDIS_TLS_INSECURE === 'true' ? false : true
  } : undefined
})

async function main() {
  if (!process.argv.includes('--yes')) {
    console.error('Refusing to clear Redis cache without --yes flag')
    process.exit(1)
  }

  console.log('🧹 Clearing Redis cache...\n')

  try {
    await redis.connect()
    console.log('✓ Connected to Redis')

    let cursor = '0'
    let totalDeleted = 0

    do {
      const result = await redis.scan(cursor, 'MATCH', '*', 'COUNT', 500)
      cursor = result[0]
      const keys = result[1]

      if (keys.length > 0) {
        await redis.del(...keys)
        totalDeleted += keys.length
      }
    } while (cursor !== '0')

    if (totalDeleted > 0) {
      console.log(`✓ Deleted ${totalDeleted} keys`)
    } else {
      console.log('Cache is already empty')
    }

    console.log('\n✅ Cache cleared successfully!')
  } catch (err) {
    console.error('❌ Error:', err)
    process.exit(1)
  } finally {
    await redis.quit()
  }
}

main()
