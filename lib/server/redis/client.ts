import { Redis as IORedis } from "ioredis"

import { logger } from "../logger"
import { IORedisAdapter } from "./ioredis-adapter"
import type { RedisClientLike } from "./types"

let redisInstance: RedisClientLike | null = null
let rawRedisInstance: IORedis | null = null

function createIoredisClient(redisUrl: string): RedisClientLike {
  const allowInsecureTls = process.env.REDIS_TLS_INSECURE === "true"
  const useTls = redisUrl.startsWith("rediss://")

  const client = new IORedis(redisUrl, {
    tls: useTls ? { rejectUnauthorized: !allowInsecureTls } : undefined,
    // Persistent server process: keep commands queued until Redis reconnects.
    maxRetriesPerRequest: null,
    lazyConnect: false,
    retryStrategy: (times) => Math.min(times * 200, 5000),
  })

  client.on("error", (err) => {
    logger.warn({ err }, "Redis connection error")
  })

  rawRedisInstance = client

  return new IORedisAdapter(client)
}

export function getRedisClient(): RedisClientLike {
  if (redisInstance) return redisInstance

  const redisUrl = process.env.REDIS_URL
  if (!redisUrl) {
    throw new Error("Redis configuration missing: REDIS_URL required")
  }

  redisInstance = createIoredisClient(redisUrl)
  return redisInstance
}

export async function disconnectRedisClient(): Promise<void> {
  const client = rawRedisInstance
  rawRedisInstance = null
  redisInstance = null

  if (!client) {
    return
  }

  try {
    await client.quit()
  } catch {
    client.disconnect(false)
  }
}
