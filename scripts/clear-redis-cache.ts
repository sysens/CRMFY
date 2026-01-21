// Clear Redis cache
import Redis from 'ioredis'
import * as dotenv from 'dotenv'

dotenv.config()

const redis = new Redis(process.env.REDIS_URL!, {
  maxRetriesPerRequest: 3,
  lazyConnect: true,
  tls: process.env.REDIS_URL?.startsWith('rediss://') ? {
    rejectUnauthorized: false
  } : undefined
})

async function main() {
  console.log('🧹 Clearing Redis cache...\n')

  try {
    await redis.connect()
    console.log('✓ Connected to Redis')

    // Get all keys
    const keys = await redis.keys('*')
    console.log(`Found ${keys.length} keys in cache`)

    if (keys.length > 0) {
      // Delete all keys
      await redis.del(...keys)
      console.log(`✓ Deleted ${keys.length} keys`)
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
