import { PrismaClient } from '@prisma/client'
import { logger } from './utils/logger'

export const prisma = new PrismaClient({
  datasourceUrl: process.env.DATABASE_URL,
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
