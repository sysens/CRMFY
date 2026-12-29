/**
 * Database Client Module
 * 
 * Bu modul Prisma client'ni boshqaradi va quyidagi xususiyatlarni taqdim etadi:
 * 
 * Features:
 * - Connection pooling (NeonDB va standart PostgreSQL uchun)
 * - Circuit breaker pattern (database xatolarini boshqarish)
 * - Automatic retry with exponential backoff
 * - Read replica support
 * - Serverless / managed platform optimization (Railway, Neon, Lambda)
 * - Connection warmup for cold starts
 * - Slow query logging (development mode)
 * 
 * Circuit Breaker States:
 * - closed: Normal operation
 * - open: Blocking requests after multiple failures
 * - half-open: Testing recovery after timeout
 * 
 * @example
 * ```typescript
 * import { prisma, withRetry } from "@/lib/server/db"
 * 
 * // Direct query
 * const users = await prisma.user.findMany()
 * 
 * // With retry
 * const data = await withRetry(() => prisma.deal.findMany(), "getDealList")
 * ```
 */

import { PrismaClient } from "@prisma/client"
import {
  PrismaClientInitializationError,
  PrismaClientKnownRequestError,
} from "@prisma/client/runtime/library"
import { withOptimize } from "@prisma/extension-optimize"
import { logger } from "../logger"

declare global {
  var __prisma: PrismaClient | undefined
  var __prismaWarmupDone: boolean | undefined
  var __readReplica: PrismaClient | undefined
  var __circuitBreaker: CircuitBreaker | undefined
  var __prismaReconnectPromise: Promise<void> | undefined
  var __prismaReconnectBlockedUntilMs: number | undefined
  var __prismaCleanupRegistered: boolean | undefined
  var __prismaWarmupIntervalStarted: boolean | undefined
  /** Log "Database connected" faqat bir marta (Next.js dev da route almashtirganda qayta log chiqmasin) */
  var __prismaConnectionLogged: boolean | undefined
  var __prismaWarmupLogged: boolean | undefined
  /** Neon pooled URL ogohlantirishi bir marta chiqishi uchun */
  var __neonPoolerWarned: boolean | undefined
}

interface PoolConfig {
  connectionLimit: number
  poolTimeout: number
  connectTimeout: number
  idleTimeout: number
  serviceName: RuntimeServiceName
}

interface CircuitBreaker {
  failures: number
  lastFailure: number
  state: 'closed' | 'open' | 'half-open'
}

type RuntimeServiceName = "web" | "worker" | "telegram" | "whatsapp" | "migrate" | "unknown"

interface PrismaErrorLogEvent {
  message: string
}

const CIRCUIT_BREAKER_CONFIG = {
  failureThreshold: 5,
  resetTimeout: 30000,
  halfOpenRequests: 3,
}

const RETRY_CONFIG = {
  maxRetries: 3,
  initialDelayMs: 100,
  maxDelayMs: 5000,
  backoffMultiplier: 2,
}

const ENV = process.env.NODE_ENV || "development"
const IS_PRODUCTION = ENV === "production"
const FORCE_PGBOUNCER =
  process.env.DATABASE_USE_PGBOUNCER === "1" ||
  process.env.DATABASE_USE_PGBOUNCER === "true"

function databaseUrlLooksNeon(value?: string | null): boolean {
  return typeof value === "string" && value.toLowerCase().includes("neon.tech")
}

function databaseUrlLooksPooled(value: string): boolean {
  try {
    return new URL(value).hostname.toLowerCase().includes("-pooler.")
  } catch {
    return value.toLowerCase().includes("-pooler.")
  }
}

const IS_SERVERLESS: boolean =
  databaseUrlLooksNeon(process.env.DATABASE_URL) ||
  databaseUrlLooksNeon(process.env.DIRECT_URL)

function readPositiveIntegerEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim()
  if (!raw) return fallback
  const parsed = Number.parseInt(raw, 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

function resolveRuntimeServiceName(): RuntimeServiceName {
  const raw = (
    process.env.CRMFY_SERVICE_NAME ||
    process.env.SERVICE_NAME ||
    (process.env.CRMFY_WORKER === "1" ? "worker" : "web")
  ).toLowerCase()

  if (raw.includes("migrate")) return "migrate"
  if (raw.includes("telegram")) return "telegram"
  if (raw.includes("whatsapp")) return "whatsapp"
  if (raw.includes("worker")) return "worker"
  if (raw.includes("web")) return "web"
  return "unknown"
}

const RUNTIME_SERVICE_NAME = resolveRuntimeServiceName()

function getDefaultConnectionLimit(serviceName: RuntimeServiceName): number {
  if (!IS_PRODUCTION) {
    return IS_SERVERLESS ? 5 : 10
  }

  if (serviceName === "web") return 8
  if (serviceName === "worker") return 4
  if (serviceName === "telegram") return 3
  if (serviceName === "whatsapp") return 3
  if (serviceName === "migrate") return 1
  return IS_SERVERLESS ? 5 : 10
}

const POOL_CONFIG: PoolConfig = {
  serviceName: RUNTIME_SERVICE_NAME,
  connectionLimit: readPositiveIntegerEnv(
    "DATABASE_CONNECTION_LIMIT",
    getDefaultConnectionLimit(RUNTIME_SERVICE_NAME)
  ),
  poolTimeout: readPositiveIntegerEnv(
    "DATABASE_POOL_TIMEOUT_SECONDS",
    IS_PRODUCTION ? 10 : 10
  ),
  connectTimeout: readPositiveIntegerEnv(
    "DATABASE_CONNECT_TIMEOUT_SECONDS",
    10
  ),
  idleTimeout: IS_PRODUCTION ? (IS_SERVERLESS ? 30 : 600) : 60,
}

function getCircuitBreaker(): CircuitBreaker {
  if (!global.__circuitBreaker) {
    global.__circuitBreaker = {
      failures: 0,
      lastFailure: 0,
      state: 'closed',
    }
  }
  return global.__circuitBreaker
}

function updateCircuitBreaker(success: boolean): void {
  const cb = getCircuitBreaker()

  if (success) {
    cb.failures = 0
    cb.state = 'closed'
  } else {
    cb.failures++
    cb.lastFailure = Date.now()

    if (cb.failures >= CIRCUIT_BREAKER_CONFIG.failureThreshold) {
      cb.state = 'open'
      logger.error({ failures: cb.failures }, "Circuit breaker opened - database connection failing")
    }
  }
}

function canAttemptRequest(): boolean {
  const cb = getCircuitBreaker()

  if (cb.state === 'closed') return true

  if (cb.state === 'open') {
    const timeSinceLastFailure = Date.now() - cb.lastFailure
    if (timeSinceLastFailure >= CIRCUIT_BREAKER_CONFIG.resetTimeout) {
      cb.state = 'half-open'
      logger.info("Circuit breaker half-open - attempting recovery")
      return true
    }
    return false
  }

  return true
}

function isRetryableError(error: unknown): boolean {
  if (error instanceof PrismaClientKnownRequestError) {
    const retryableCodes = ['P1001', 'P1002', 'P1008', 'P1017', 'P2024']
    return retryableCodes.includes(error.code)
  }

  if (error instanceof PrismaClientInitializationError) {
    return true
  }

  if (error instanceof Error) {
    const retryableMessages = [
      'Connection refused',
      'Connection reset',
      'ETIMEDOUT',
      'ECONNRESET',
      'ENOTFOUND',
      'socket hang up',
      'connect ECONNREFUSED',
      'Too many connections',
      'Connection pool timeout',
    ]
    return retryableMessages.some(msg => error.message.includes(msg))
  }

  return false
}

export function isDatabasePoolPressureError(error: Error): boolean {
  const message = error.message
  return (
    message.includes("Unable to check out process from the pool") ||
    message.includes("Connection pool timeout") ||
    message.includes("Timed out fetching a new connection") ||
    message.includes("Too many connections") ||
    message.includes("remaining connection slots are reserved")
  )
}

export async function recoverPrismaAfterPoolPressure(context: string): Promise<void> {
  const now = Date.now()
  if ((global.__prismaReconnectBlockedUntilMs ?? 0) > now) return
  if (global.__prismaReconnectPromise) return global.__prismaReconnectPromise

  global.__prismaReconnectBlockedUntilMs = now + 30_000
  global.__prismaReconnectPromise = (async () => {
    const clients = Array.from(new Set([prismaClient, readReplicaClient].filter(Boolean)))
    if (clients.length === 0) return

    logger.warn(
      { context, serviceName: POOL_CONFIG.serviceName, clients: clients.length },
      "Database pool pressure detected; resetting Prisma connections after cooldown"
    )

    await Promise.allSettled(clients.map((client) => client!.$disconnect()))
    prismaClient = undefined
    readReplicaClient = undefined
    if (!IS_PRODUCTION) {
      global.__prisma = undefined
      global.__readReplica = undefined
    }
  })().finally(() => {
    global.__prismaReconnectPromise = undefined
  })

  return global.__prismaReconnectPromise
}

async function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

export async function withRetry<T>(
  operation: () => Promise<T>,
  context?: string
): Promise<T> {
  if (!canAttemptRequest()) {
    const cb = getCircuitBreaker()
    const retryAfter = Math.ceil((CIRCUIT_BREAKER_CONFIG.resetTimeout - (Date.now() - cb.lastFailure)) / 1000)
    throw new Error(`Database circuit breaker is open. Retry after ${retryAfter}s`)
  }

  let lastError: unknown

  for (let attempt = 0; attempt < RETRY_CONFIG.maxRetries; attempt++) {
    try {
      const result = await operation()
      updateCircuitBreaker(true)
      return result
    } catch (error) {
      lastError = error

      if (!isRetryableError(error)) {
        throw error
      }

      const delay = Math.min(
        RETRY_CONFIG.initialDelayMs * Math.pow(RETRY_CONFIG.backoffMultiplier, attempt),
        RETRY_CONFIG.maxDelayMs
      )

      logger.warn({
        attempt: attempt + 1,
        maxRetries: RETRY_CONFIG.maxRetries,
        delay,
        error: error instanceof Error ? error.message : String(error),
        context,
      }, "Database operation failed, retrying...")

      await sleep(delay)
    }
  }

  updateCircuitBreaker(false)
  logger.error({
    context,
    error: lastError instanceof Error ? lastError.message : String(lastError),
  }, "Database operation failed after all retries")

  throw lastError
}

function buildConnectionUrl(isReadReplica = false): string {
  const baseUrl = isReadReplica
    ? process.env.DATABASE_READ_REPLICA_URL || process.env.DATABASE_URL
    : RUNTIME_SERVICE_NAME === "migrate"
      ? process.env.DIRECT_URL || process.env.DATABASE_URL
      : process.env.DATABASE_URL

  if (!baseUrl) {
    throw new Error("DATABASE_URL environment variable is required")
  }

  if (!isReadReplica && databaseUrlLooksNeon(baseUrl) && !databaseUrlLooksPooled(baseUrl) && RUNTIME_SERVICE_NAME !== "migrate") {
    if (!global.__neonPoolerWarned) {
      global.__neonPoolerWarned = true
      logger.warn(
        "Neon runtime DATABASE_URL pooled endpoint emas (host *-pooler.*.neon.tech bo'lishi kerak). " +
          "Connection pool timeoutlarni kamaytirish uchun runtime servislar pooled URL ishlatsin; migration esa DIRECT_URL ishlatadi."
      )
    }
  }

  const url = new URL(baseUrl)
  url.searchParams.set("connection_limit", String(POOL_CONFIG.connectionLimit))
  url.searchParams.set("pool_timeout", String(POOL_CONFIG.poolTimeout))
  url.searchParams.set("connect_timeout", String(POOL_CONFIG.connectTimeout))

  const explicitSslMode = process.env.DATABASE_SSLMODE?.trim()
  if (!url.searchParams.has("sslmode")) {
    const hostname = url.hostname.toLowerCase()
    const isLoopbackHost =
      hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      hostname === "::1"
    const isLocalServiceHost =
      !hostname.includes(".") || hostname.endsWith(".local") || hostname.endsWith(".internal")

    if (explicitSslMode) {
      url.searchParams.set("sslmode", explicitSslMode)
    } else if (!isLoopbackHost && !isLocalServiceHost) {
      url.searchParams.set("sslmode", "require")
    }
  }

  const shouldUsePgbouncer =
    RUNTIME_SERVICE_NAME !== "migrate" &&
    (FORCE_PGBOUNCER || databaseUrlLooksPooled(baseUrl))

  if (shouldUsePgbouncer) {
    url.searchParams.set("pgbouncer", "true")
    url.searchParams.set("statement_cache_size", "0")
  }

  return url.toString()
}

async function warmupConnection(client: PrismaClient): Promise<void> {
  if (global.__prismaWarmupDone) return

  try {
    await withRetry(
      () => client.$queryRaw`SELECT 1`,
      "warmup"
    )
    global.__prismaWarmupDone = true
    if (!global.__prismaWarmupLogged) {
      global.__prismaWarmupLogged = true
      logger.info("Database connection warmed up")
    }
  } catch (error) {
    logger.warn({ err: error }, "Database warmup failed, will retry on first query")
  }
}

function attachSlowQueryLogger(client: PrismaClient): void {
  if (IS_PRODUCTION) return

  const prismaExtended = client as PrismaClient & {
    $on?: (event: string, callback: (e: PrismaQueryEvent) => void) => void
  }

  prismaExtended.$on?.("query", (e: PrismaQueryEvent) => {
    if (e.duration > 500) {
      logger.warn(
        {
          query: e.query?.substring(0, 200),
          duration: e.duration,
          params: e.params?.substring(0, 100),
        },
        "Slow query detected"
      )
    }
  })
}

function ensureProductionWarmupInterval(client: PrismaClient): void {
  if (!IS_SERVERLESS || !IS_PRODUCTION || RUNTIME_SERVICE_NAME === "migrate" || global.__prismaWarmupIntervalStarted) return

  const WARMUP_INTERVAL = 4 * 60 * 1000
  setInterval(async () => {
    try {
      await client.$queryRaw`SELECT 1`
      logger.debug("Database warmup query executed")
    } catch (error) {
      logger.warn({ err: error }, "Database warmup query failed")
    }
  }, WARMUP_INTERVAL)

  global.__prismaWarmupIntervalStarted = true
  logger.info(`Database warmup interval started (${WARMUP_INTERVAL / 1000}s)`)
}

const createPrismaClient = (isReadReplica = false): PrismaClient => {
  const connectionUrl = buildConnectionUrl(isReadReplica)

  const baseClient = new PrismaClient({
    log: IS_PRODUCTION
      ? [{ level: "error", emit: "stdout" }]
      : [
          { level: "query", emit: "event" },
          { level: "error", emit: "event" },
          { level: "warn", emit: "stdout" },
        ],
    datasources: {
      db: { url: connectionUrl },
    },
  })

  if (!IS_PRODUCTION) {
    baseClient.$on("error", (e: PrismaErrorLogEvent) => {
      const msg = e.message ?? ""
      if (/Connection.*Closed|kind:\s*Closed|Error in PostgreSQL connection/.test(msg)) return
      logger.error({ message: msg }, "Prisma error")
    })
  }

  // Optimize extension faqat production API jarayonida yoqiladi.
  // Development (bun run dev) da Turbopack/HMR + tracing context farqlari sabab
  // prisma extension "span is expected" xatolari berishi mumkin.
  const optimizeApiKey = process.env.OPTIMIZE_API_KEY
  const isWorker = process.env.CRMFY_WORKER === "1"
  const optimizeExplicitlyEnabled =
    process.env.PRISMA_OPTIMIZE_ENABLED === "1" ||
    process.env.PRISMA_OPTIMIZE_ENABLED === "true"
  const shouldUseOptimize =
    Boolean(optimizeApiKey) &&
    !isWorker &&
    IS_PRODUCTION &&
    optimizeExplicitlyEnabled

  let client: PrismaClient = baseClient
  if (shouldUseOptimize && optimizeApiKey) {
    client = baseClient.$extends(withOptimize({ apiKey: optimizeApiKey })) as PrismaClient
  }

  attachSlowQueryLogger(baseClient)
  if (!isReadReplica) {
    ensureProductionWarmupInterval(baseClient)
  }

  baseClient
    .$connect()
    .then(() => {
      logger.info({
        isReadReplica,
        poolSize: POOL_CONFIG.connectionLimit,
        poolTimeoutSeconds: POOL_CONFIG.poolTimeout,
        connectTimeoutSeconds: POOL_CONFIG.connectTimeout,
        serviceName: POOL_CONFIG.serviceName,
        isServerless: IS_SERVERLESS,
      }, `Database ${isReadReplica ? "(read replica) " : ""}connected successfully`)
      if (!isReadReplica) warmupConnection(baseClient)
    })
    .catch((err: Error) => {
      logger.error({ err }, `Failed to connect to database${isReadReplica ? " (read replica)" : ""}`)
    })

  return client
}

let prismaClient: PrismaClient | undefined = global.__prisma
let readReplicaClient: PrismaClient | undefined = global.__readReplica

function getPrismaClient(): PrismaClient {
  if (prismaClient) {
    return prismaClient
  }

  prismaClient = createPrismaClient()
  if (!IS_PRODUCTION) {
    global.__prisma = prismaClient
  }

  return prismaClient
}

function getReadReplicaClient(): PrismaClient {
  if (!process.env.DATABASE_READ_REPLICA_URL) {
    return getPrismaClient()
  }

  if (readReplicaClient) {
    return readReplicaClient
  }

  readReplicaClient = createPrismaClient(true)
  if (!IS_PRODUCTION) {
    global.__readReplica = readReplicaClient
  }

  return readReplicaClient
}

function createLazyPrismaClient(getClient: () => PrismaClient): PrismaClient {
  return new Proxy({} as PrismaClient, {
    get(_target, prop) {
      const client = getClient()
      const value = client[prop as keyof PrismaClient]
      return typeof value === "function" ? value.bind(client) : value
    },
  })
}

export const prisma: PrismaClient = createLazyPrismaClient(getPrismaClient)
export const readReplica: PrismaClient = createLazyPrismaClient(getReadReplicaClient)

interface PrismaQueryEvent {
  query: string
  duration: number
  params: string
}

if (!IS_PRODUCTION) {
  const prismaExtended = prisma as PrismaClient & { $on?: (event: string, callback: (e: PrismaQueryEvent) => void) => void }
  prismaExtended.$on?.("query", (e: PrismaQueryEvent) => {
    if (e.duration > 500) {
      logger.warn(
        {
          query: e.query?.substring(0, 200),
          duration: e.duration,
          params: e.params?.substring(0, 100),
        },
        "Slow query detected"
      )
    }
  })
}

export function getPoolConfig(): PoolConfig & { isServerless: boolean } {
  return {
    ...POOL_CONFIG,
    isServerless: IS_SERVERLESS,
  }
}

export function getReadReplica(): PrismaClient {
  return getReadReplicaClient()
}

export function getReadClient(): PrismaClient {
  return getReadReplicaClient()
}

export async function readQuery<T>(queryFn: (client: PrismaClient) => Promise<T>): Promise<T> {
  return withRetry(() => queryFn(getReadReplicaClient()), "readQuery")
}

export function getCircuitBreakerStatus(): { state: string; failures: number; canRetry: boolean } {
  const cb = getCircuitBreaker()
  return {
    state: cb.state,
    failures: cb.failures,
    canRetry: canAttemptRequest(),
  }
}

if (typeof process !== "undefined") {
  if (!global.__prismaCleanupRegistered) {
    global.__prismaCleanupRegistered = true

    const cleanup = async () => {
      if (!prismaClient && !readReplicaClient) return

      logger.info("Disconnecting from database...")
      const clients = Array.from(new Set([prismaClient, readReplicaClient].filter(Boolean)))
      await Promise.all(clients.map((client) => client!.$disconnect()))
    }

    // `once`: async cleanup event loop'ni qayta uyg'otadi va beforeExit yana chaqiriladi,
    // `on` bilan skriptlar hech qachon tugamaydi.
    process.once("beforeExit", cleanup)
    process.on("SIGINT", async () => {
      await cleanup()
      process.exit(0)
    })
    process.on("SIGTERM", async () => {
      await cleanup()
      process.exit(0)
    })
  }
}
