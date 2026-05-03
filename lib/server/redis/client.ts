import { Redis as IORedis } from "ioredis"

import { logger } from "../logger"
import { IORedisAdapter } from "./ioredis-adapter"
import type { RedisClientLike } from "./types"

let redisInstance: RedisClientLike | null = null
let rawRedisInstance: IORedis | null = null

function readPositiveIntegerEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim()
  if (!raw) return fallback
  const parsed = Number.parseInt(raw, 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

function createIoredisClient(redisUrl: string): RedisClientLike {
  const allowInsecureTls = process.env.REDIS_TLS_INSECURE === "true"
  const useTls = redisUrl.startsWith("rediss://")
  const commandTimeout = readPositiveIntegerEnv("REDIS_COMMAND_TIMEOUT_MS", 1500)
  const socketTimeout = readPositiveIntegerEnv("REDIS_SOCKET_TIMEOUT_MS", 5000)
  const connectTimeout = readPositiveIntegerEnv("REDIS_CONNECT_TIMEOUT_MS", 5000)
  const maxRetriesPerRequest = readPositiveIntegerEnv("REDIS_MAX_RETRIES_PER_REQUEST", 1)

  const client = new IORedis(redisUrl, {
    tls: useTls ? { rejectUnauthorized: !allowInsecureTls } : undefined,
    maxRetriesPerRequest,
    lazyConnect: false,
    enableOfflineQueue: false,
    commandTimeout,
    socketTimeout,
    connectTimeout,
    retryStrategy: (times) => Math.min(250 * 2 ** Math.min(times, 5), 5000),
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
