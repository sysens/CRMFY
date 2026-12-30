import { PrismaClient } from "@prisma/client"
import { logger } from "../logger"
import { prisma } from "./client"

interface PrismaError extends Error {
  code?: string
}

export async function withRetry<T>(
  operation: () => Promise<T>,
  options: { maxRetries?: number; baseDelayMs?: number; maxDelayMs?: number } = {}
): Promise<T> {
  const { maxRetries = 3, baseDelayMs = 1000, maxDelayMs = 10000 } = options
  let lastError: Error | undefined

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await operation()
    } catch (error) {
      lastError = error as Error
      const prismaError = lastError as PrismaError

      const isRetryable =
        lastError.message?.includes("connection") ||
        lastError.message?.includes("Connection terminated") ||
        lastError.message?.includes("timeout") ||
        lastError.message?.includes("ECONNREFUSED") ||
        lastError.message?.includes("Too many connections") ||
        lastError.message?.includes("Connection pool timeout") ||
        lastError.message?.includes("prepared statement") ||
        prismaError.code === "P2024" ||
        prismaError.code === "P2010"

      if (!isRetryable || attempt === maxRetries) {
        throw lastError
      }

      const delay = Math.min(baseDelayMs * Math.pow(2, attempt - 1), maxDelayMs)
      const jitter = delay * 0.2 * Math.random()

      logger.warn(
        {
          attempt,
          maxRetries,
          nextDelayMs: delay + jitter,
          error: lastError.message,
        },
        "Database operation failed, retrying with exponential backoff..."
      )

      await new Promise((resolve) => setTimeout(resolve, delay + jitter))
    }
  }

  throw lastError
}

export async function executeWithTimeout<T>(
  operation: () => Promise<T>,
  timeoutMs: number = 30000
): Promise<T> {
  const timeoutPromise = new Promise<never>((_, reject) => {
    setTimeout(() => {
      reject(new Error(`Operation timed out after ${timeoutMs}ms`))
    }, timeoutMs)
  })

  return Promise.race([operation(), timeoutPromise])
}

export async function batchOperation<T, R>(
  items: T[],
  operation: (item: T) => Promise<R>,
  options: { batchSize?: number; concurrency?: number; delayMs?: number } = {}
): Promise<R[]> {
  const { batchSize = 100, concurrency = 5, delayMs = 0 } = options
  const results: R[] = []

  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize)

    for (let j = 0; j < batch.length; j += concurrency) {
      const chunk = batch.slice(j, j + concurrency)
      const chunkResults = await Promise.all(chunk.map(operation))
      results.push(...chunkResults)

      if (delayMs > 0 && j + concurrency < batch.length) {
        await new Promise((resolve) => setTimeout(resolve, delayMs))
      }
    }

    if (i + batchSize < items.length && delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayMs))
    }
  }

  return results
}

interface PrismaModelUpsert {
  upsert: (args: { where: Record<string, unknown>; update: Record<string, unknown>; create: unknown }) => ReturnType<typeof prisma.contact.upsert>
}

export async function bulkUpsert<T extends { id?: string }>(
  model: keyof PrismaClient,
  items: T[],
  uniqueFields: (keyof T)[],
  updateFields: (keyof T)[]
): Promise<number> {
  if (items.length === 0) return 0

  let count = 0
  const batchSize = 50

  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize)
    const operations = batch.map((item) => {
      const where: Record<string, unknown> = {}
      for (const field of uniqueFields) {
        where[field as string] = item[field]
      }

      const update: Record<string, unknown> = {}
      for (const field of updateFields) {
        if (item[field] !== undefined) {
          update[field as string] = item[field]
        }
      }

      const prismaModel = (prisma as unknown as Record<string, PrismaModelUpsert>)[model as string]
      return prismaModel.upsert({
        where,
        update,
        create: item,
      })
    })

    await prisma.$transaction(operations)
    count += batch.length
  }

  return count
}

export async function optimizedFindMany<T>(
  queryFn: () => Promise<T[]>,
  _options: { chunkSize?: number; useReadReplica?: boolean } = {}
): Promise<T[]> {
  return queryFn()
}

interface PrismaModelCount {
  count: (args: { where: Record<string, unknown> }) => Promise<number>
}

export async function countWithEstimate(
  model: string,
  where: Record<string, unknown>,
  threshold: number = 10000
): Promise<{ count: number; isEstimate: boolean }> {
  try {
    const tableName = model.toLowerCase()
    const estimate = await prisma.$queryRaw<{ reltuples: number }[]>`
      SELECT reltuples::bigint as reltuples 
      FROM pg_class 
      WHERE relname = ${tableName}
    `

    if (estimate[0]?.reltuples && estimate[0].reltuples > threshold) {
      return { count: Math.round(estimate[0].reltuples), isEstimate: true }
    }
  } catch (error) {
    logger.debug({ err: error }, "Failed to get table estimate, falling back to exact count")
  }

  const prismaModel = (prisma as unknown as Record<string, PrismaModelCount>)[model]
  const exactCount = await prismaModel.count({ where })
  return { count: exactCount, isEstimate: false }
}
