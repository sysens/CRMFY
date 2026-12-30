// Clear Redis cache
import Redis from 'ioredis'
import * as dotenv from 'dotenv'

import { isCacheKey } from './lib/cache-keys'

dotenv.config()

// Navbatlar va sessiyalar ham shu Redis'da: ularni faqat alohida, ochiq nomlangan bayroq o'chiradi
const flushEverything = process.argv.includes('--flush-everything')

const redis = new Redis(process.env.REDIS_URL!, {
  maxRetriesPerRequest: 3,
  lazyConnect: true,
  tls: process.env.REDIS_URL?.startsWith('rediss://') ? {
    rejectUnauthorized: process.env.REDIS_TLS_INSECURE === 'true' ? false : true
  } : undefined
})

async function main() {
  if (flushEverything) {
    console.warn(
      'WARNING: --flush-everything deletes ALL Redis keys. Lost for good: unsent and unprocessed messages, ' +
        'delayed automations and workflow waits, webhook retries. All users are logged out and rate limits are reset.'
    )
  }
  if (!process.argv.includes('--yes')) {
    console.error('Refusing to clear Redis cache without --yes flag')
    process.exit(1)
  }

  console.log(flushEverything ? '🧹 Deleting all Redis keys...\n' : '🧹 Clearing Redis cache...\n')

  try {
    await redis.connect()
    console.log('✓ Connected to Redis')

    let cursor = '0'
    let totalDeleted = 0

    do {
      const result = await redis.scan(cursor, 'MATCH', '*', 'COUNT', 500)
      cursor = result[0]
      const keys = flushEverything ? result[1] : result[1].filter(isCacheKey)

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

    console.log(
      flushEverything
        ? '\n✅ Redis is empty: queues and sessions were deleted too'
        : '\n✅ Cache cleared. Queued messages, sessions and rate limits were kept'
    )
  } catch (err) {
    console.error('❌ Error:', err)
    process.exit(1)
  } finally {
    await redis.quit()
  }
}

main()
