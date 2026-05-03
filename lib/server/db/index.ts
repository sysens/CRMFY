import type { PrismaClient } from "@prisma/client"

import {
  prisma as basePrisma,
  readReplica,
  getPoolConfig,
  getReadReplica,
  getReadClient,
  readQuery,
  getCircuitBreakerStatus,
  isDatabasePoolPressureError,
  recoverPrismaAfterPoolPressure,
} from "./client"
import { getDbRequestScope } from "./request-scope"
import { getIsolatedPrisma } from "./scoped"

function createRequestScopedPrismaProxy(): PrismaClient {
  return new Proxy({} as PrismaClient, {
    get(_target, prop) {
      const scope = getDbRequestScope()
      const client = (scope
        ? getIsolatedPrisma(scope.workspaceId)
        : basePrisma) as PrismaClient
      const value = client[prop as keyof PrismaClient]
      return typeof value === "function" ? value.bind(client) : value
    },
  })
}

export const prisma: PrismaClient = createRequestScopedPrismaProxy()
export {
  readReplica,
  getPoolConfig,
  getReadReplica,
  getReadClient,
  readQuery,
  getCircuitBreakerStatus,
  isDatabasePoolPressureError,
  recoverPrismaAfterPoolPressure,
}
export { 
  cachedQuery, 
  invalidateCacheByTag, 
  invalidateCacheByKeys, 
  getCacheKey, 
  invalidateEntityCache,
  CACHE_STRATEGIES 
} from "./cache"
export { withTransaction, withLongTransaction, batchQueries } from "./transactions"
export { healthCheck, getConnectionMetrics } from "./metrics"
export { getIsolatedPrisma, createWorkspacePrisma, type WorkspaceScopedPrisma } from "./scoped"
export { runWithDbRequestScope, getDbRequestScope, type DbRequestScope } from "./request-scope"
export { 
  withRetry, 
  executeWithTimeout, 
  batchOperation, 
  bulkUpsert, 
  optimizedFindMany, 
  countWithEstimate 
} from "./operations"
export {
  buildCursorQuery,
  processCursorResults,
  processHybridResults,
  getOffsetFromPage,
  encodeCursor,
  decodeCursor,
  buildCompositeCursor,
  parseCompositeCursor,
  type CursorPaginationParams,
  type CursorPaginationResult,
  type OffsetPaginationParams,
  type OffsetPaginationResult,
  type HybridPaginationParams,
  type HybridPaginationResult,
  type CompositeCursor,
} from "./pagination"
