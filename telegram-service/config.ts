import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { config as loadDotenv } from 'dotenv'
import { logger } from './utils/logger'

// Imports run before server.ts code, and the Prisma client no longer reads .env by itself.
function loadEnvironment(): void {
  const candidates = [
    resolve(process.cwd(), '.env'),
    resolve(process.cwd(), '..', '.env'),
  ]

  for (const envPath of candidates) {
    if (!existsSync(envPath)) continue
    loadDotenv({ path: envPath, override: false })
  }
}

loadEnvironment()
process.env.CRMFY_SERVICE_NAME = process.env.CRMFY_SERVICE_NAME || 'telegram'

function readPositiveIntegerEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim()
  if (!raw) return fallback
  const parsed = Number.parseInt(raw, 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

// This service is built alone, so the rules of lib/server/db/adapter.ts are repeated here.
function createDatabaseAdapter(databaseUrl: string): PrismaPg {
  const url = new URL(databaseUrl)

  if (!url.searchParams.has('sslmode')) {
    const isLocalHost = /^([^.]+|127\.0\.0\.1|.+\.(local|internal))$/i.test(url.hostname)
    const sslMode = process.env.DATABASE_SSLMODE?.trim() || (isLocalHost ? undefined : 'require')
    if (sslMode) url.searchParams.set('sslmode', sslMode)
  }

  // pg reads require/prefer as verify-full; in Prisma they accept any certificate unless sslaccept=strict.
  if (
    ['require', 'prefer'].includes(url.searchParams.get('sslmode') ?? '') &&
    url.searchParams.get('sslaccept') !== 'strict'
  ) {
    url.searchParams.set('uselibpqcompat', 'true')
  }

  return new PrismaPg({
    connectionString: url.toString(),
    max: readPositiveIntegerEnv('DATABASE_CONNECTION_LIMIT', 3),
    connectionTimeoutMillis:
      Math.max(
        readPositiveIntegerEnv('DATABASE_POOL_TIMEOUT_SECONDS', 10),
        readPositiveIntegerEnv('DATABASE_CONNECT_TIMEOUT_SECONDS', 10)
      ) * 1000,
    idleTimeoutMillis: 300_000,
    allowExitOnIdle: true,
  })
}

if (!process.env.DATABASE_URL) {
  logger.error('DATABASE_URL not set in environment variables')
  process.exit(1)
}

export const prisma = new PrismaClient({
  adapter: createDatabaseAdapter(process.env.DATABASE_URL),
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
