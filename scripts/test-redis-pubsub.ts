// Test Redis pub/sub
import Redis from 'ioredis'
import * as dotenv from 'dotenv'

dotenv.config()

const allowInsecureTls = process.env.REDIS_TLS_INSECURE === "true"

const subscriber = new Redis(process.env.REDIS_URL!, {
  tls: process.env.REDIS_URL?.startsWith('rediss://')
    ? { rejectUnauthorized: !allowInsecureTls }
    : undefined,
  maxRetriesPerRequest: 3,
  lazyConnect: true,
})

const publisher = new Redis(process.env.REDIS_URL!, {
  tls: process.env.REDIS_URL?.startsWith('rediss://')
    ? { rejectUnauthorized: !allowInsecureTls }
    : undefined,
  maxRetriesPerRequest: 3,
  lazyConnect: true,
})

async function main() {
  console.log('🧪 Testing Redis Pub/Sub...\n')

  try {
    await Promise.all([subscriber.connect(), publisher.connect()])
    console.log('✓ Connected to Redis\n')

    // Subscribe to telegram channels
    await subscriber.subscribe('telegram:message', (err) => {
      if (err) {
        console.error('❌ Failed to subscribe:', err)
      } else {
        console.log('✓ Subscribed to telegram:message channel\n')
      }
    })

    subscriber.on('message', (channel, message) => {
      console.log(`📨 Received message on ${channel}:`)
      console.log(JSON.parse(message))
      console.log()
    })

    // Send a test message
    console.log('📤 Sending test message...\n')
    await publisher.publish('telegram:message', JSON.stringify({
      workspaceId: 'test-workspace',
      channelAccountId: 'test-channel',
      chatId: '123456',
      messageId: 'test-msg-1',
      text: 'Test message from script',
      timestamp: Math.floor(Date.now() / 1000),
    }))

    console.log('✓ Test message sent\n')
    console.log('Waiting for messages... (Press Ctrl+C to exit)\n')

    // Keep the script running
    await new Promise(() => {})
  } catch (err) {
    console.error('❌ Error:', err)
    process.exit(1)
  }
}

main()
