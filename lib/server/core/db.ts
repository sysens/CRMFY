export {
  prisma,
  readReplica,
  getPoolConfig,
  getReadReplica,
  getReadClient,
  readQuery,
  getCircuitBreakerStatus,
  withRetry,
} from "../db/client"
export {
  runWithDbRequestScope,
  getDbRequestScope,
  enterDbRequestScope,
  clearDbRequestScope,
  type DbRequestScope,
} from "../db/request-scope"

export {
  cachedQuery,
  invalidateCacheByTag,
  invalidateCacheByKeys,
  getCacheKey,
  invalidateEntityCache,
  CACHE_STRATEGIES,
} from "../db/cache"

export {
  withTransaction,
  withLongTransaction,
  batchQueries,
} from "../db/transactions"

export {
  healthCheck,
  getConnectionMetrics,
} from "../db/metrics"

export {
  getIsolatedPrisma,
  createWorkspacePrisma,
  type WorkspaceScopedPrisma,
} from "../db/scoped"

export {
  executeWithTimeout,
  batchOperation,
  bulkUpsert,
  optimizedFindMany,
  countWithEstimate,
} from "../db/operations"

export async function ensureDb() {
  const { healthCheck: check } = await import("../db/metrics")
  const { prisma: client } = await import("../db/client")
  const health = await check()
  if (!health.primary) {
    throw new Error("Database connection failed")
  }
  return client
}
