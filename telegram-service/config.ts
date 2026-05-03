import { PrismaClient } from '@prisma/client'
import { logger } from './utils/logger'

process.env.CRMFY_SERVICE_NAME = process.env.CRMFY_SERVICE_NAME || 'telegram'

function readPositiveIntegerEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim()
  if (!raw) return fallback
  const parsed = Number.parseInt(raw, 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

function buildTelegramDatabaseUrl(): string | undefined {
  const baseUrl = process.env.DATABASE_URL
  if (!baseUrl) return undefined

  const url = new URL(baseUrl)
  url.searchParams.set(
    'connection_limit',
    String(readPositiveIntegerEnv('DATABASE_CONNECTION_LIMIT', 3))
  )
  url.searchParams.set(
    'pool_timeout',
    String(readPositiveIntegerEnv('DATABASE_POOL_TIMEOUT_SECONDS', 10))
  )
  url.searchParams.set(
    'connect_timeout',
    String(readPositiveIntegerEnv('DATABASE_CONNECT_TIMEOUT_SECONDS', 10))
  )

  if (url.hostname.toLowerCase().includes('-pooler.')) {
    url.searchParams.set('pgbouncer', 'true')
    url.searchParams.set('statement_cache_size', '0')
  }

  return url.toString()
}

export const prisma = new PrismaClient({
  datasourceUrl: buildTelegramDatabaseUrl(),
})

const API_ID_STR = process.env.TELEGRAM_API_ID
const API_HASH_ENV = process.env.TELEGRAM_API_HASH

if (!API_ID_STR || !API_HASH_ENV) {
  logger.error('TELEGRAM_API_ID or TELEGRAM_API_HASH not set in environment variables')
  process.exit(1)
}

const parsedApiId = parseInt(API_ID_STR, 10)
if (isNaN(parsedApiId)) {
  logger.error(`Invalid TELEGRAM_API_ID: ${API_ID_STR}`)
  process.exit(1)
}

export const API_ID = parsedApiId
export const API_HASH = API_HASH_ENV
