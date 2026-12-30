import { logger } from "./logger"
import { redis } from "./redis"
import * as Sentry from "@sentry/nextjs"

type JobData = Record<string, unknown>

/**
 * Per-execution context passed to job processors as the (optional) second argument.
 * Existing processors that only take `data` keep working unchanged.
 */
export type JobContext = {
  jobId: string
  /** When the job was added (ms); retries and deferrals keep it. */
  queuedAt: number
  /** 1-based attempt number of the current execution. */
  attempt: number
  maxAttempts: number
  /** True when a thrown error will NOT be retried (job goes to failed/DLQ). */
  isFinalAttempt: boolean
  /**
   * Multi-consumer jobs can mark finished steps; the marks are persisted at once, so a retry
   * (or a recovery after the worker was killed) skips the already-completed steps.
   */
  isStepCompleted: (step: string) => boolean
  markStepCompleted: (step: string) => Promise<void>
}

/**
 * Thrown by a processor when the job cannot run yet: it is re-queued after `delayMs`
 * without using up an attempt.
 */
export class JobDeferredError extends Error {
  readonly delayMs: number

  constructor(reason: string, delayMs: number) {
    super(reason)
    this.name = "JobDeferredError"
    this.delayMs = delayMs
  }
}

type JobProcessor<T> = (data: T, context: JobContext) => Promise<void>
type ProcessNextOptions = {
  processingTimeoutMs?: number
}
type WorkerOptions = {
  pollInterval?: number
  batchSize?: number
  useBlocking?: boolean
  processingTimeoutMs?: number
}

interface QueueJob<T> {
  id: string
  data: T
  createdAt: number
  attempts: number
  maxAttempts: number
  status: 'pending' | 'processing' | 'completed' | 'failed'
  processingStartedAt?: number
  error?: string
  completedSteps?: string[]
}

type ProcessOutcome = "empty" | "completed" | "retried" | "failed" | "skipped"

const QUEUE_PREFIX = "queue:"
/**
 * A job is only considered abandoned when it has been "processing" for longer than this AND
 * its lease key (renewed by a heartbeat while the processor runs) has expired. Must be
 * >= the longest expected job run time when no heartbeat exists (legacy entries).
 */
export const DEFAULT_PROCESSING_TIMEOUT_MS = 5 * 60_000
const DEFAULT_MAX_ATTEMPTS = 3
const DLQ_PREFIX = "dlq:"
const DLQ_MAX_LENGTH = 1000
const DLQ_DEDUPE_TTL_SECONDS = 7 * 24 * 60 * 60
const FAILED_LIST_MAX_LENGTH = 1000
const RETRY_BACKOFF_BASE_MS = 5_000
const RETRY_BACKOFF_MAX_MS = 5 * 60_000
const DELAYED_PROMOTION_BATCH = 100
const RECOVERY_INTERVAL_MS = 15_000
/** Hard cap for lease renewal so a hung processor cannot pin a job forever. */
const MAX_LEASE_LIFETIME_MS = 30 * 60_000

// Atomically moves the oldest pending job into the processing list (RPOPLPUSH semantics).
const CLAIM_SCRIPT = `
local job = redis.call('RPOP', KEYS[1])
if not job then return false end
redis.call('LPUSH', KEYS[2], job)
return job
`

// Swaps the claimed raw entry for its "processing" representation and creates the lease.
// Returns 0 when the raw entry is gone (recovered by another process) -> caller must not run it.
const MARK_PROCESSING_SCRIPT = `
if redis.call('LREM', KEYS[1], 1, ARGV[1]) == 0 then return 0 end
redis.call('LPUSH', KEYS[1], ARGV[2])
redis.call('SET', KEYS[2], '1', 'PX', ARGV[3])
return 1
`

const COMPLETE_SCRIPT = `
local removed = redis.call('LREM', KEYS[1], 1, ARGV[1])
redis.call('DEL', KEYS[2])
redis.call('INCR', KEYS[3])
return removed
`

// Moves a processing entry to the delayed set (retry with backoff).
const RETRY_SCRIPT = `
local removed = redis.call('LREM', KEYS[1], 1, ARGV[1])
redis.call('DEL', KEYS[2])
if removed == 0 then return 0 end
redis.call('ZADD', KEYS[3], ARGV[3], ARGV[2])
return 1
`

// Moves a processing entry to a list (failed list), trimming it to a max length.
const MOVE_TO_LIST_SCRIPT = `
local removed = redis.call('LREM', KEYS[1], 1, ARGV[1])
redis.call('DEL', KEYS[2])
if removed == 0 then return 0 end
redis.call('LPUSH', KEYS[3], ARGV[2])
local maxLen = tonumber(ARGV[3])
if maxLen and maxLen > 0 then redis.call('LTRIM', KEYS[3], 0, maxLen - 1) end
return 1
`

// Recovers an abandoned processing entry only when its lease no longer exists.
const RECOVER_SCRIPT = `
if redis.call('EXISTS', KEYS[3]) == 1 then return 0 end
if redis.call('LREM', KEYS[1], 1, ARGV[1]) == 0 then return 0 end
redis.call('LPUSH', KEYS[2], ARGV[2])
local maxLen = tonumber(ARGV[3])
if maxLen and maxLen > 0 then redis.call('LTRIM', KEYS[2], 0, maxLen - 1) end
return 1
`

// Atomically promotes due delayed jobs to the pending list.
const PROMOTE_DELAYED_SCRIPT = `
local jobs = redis.call('ZRANGEBYSCORE', KEYS[1], '-inf', ARGV[1], 'LIMIT', 0, ARGV[2])
for _, job in ipairs(jobs) do
  if redis.call('ZREM', KEYS[1], job) == 1 then
    redis.call('LPUSH', KEYS[2], job)
  end
end
return #jobs
`

function queueKeys(name: string) {
  const queueKey = `${QUEUE_PREFIX}${name}`
  return {
    queueKey,
    processingKey: `${queueKey}:processing`,
    failedKey: `${queueKey}:failed`,
    delayedKey: `${queueKey}:delayed`,
    completedCountKey: `${queueKey}:completed:count`,
  }
}

function leaseKeyFor(queueName: string, jobId: string): string {
  return `${QUEUE_PREFIX}${queueName}:lease:${jobId}`
}

function parseQueueJob<T extends JobData>(jobString: string): QueueJob<T> | null {
  try {
    const parsed = JSON.parse(jobString) as QueueJob<T>
    if (!parsed || typeof parsed !== "object" || typeof parsed.id !== "string") {
      return null
    }
    return parsed
  } catch {
    return null
  }
}

function toProcessingJob<T extends JobData>(job: QueueJob<T>): QueueJob<T> {
  return {
    ...job,
    attempts: job.attempts + 1,
    status: "processing",
    processingStartedAt: Date.now(),
  }
}

function toPendingJob<T extends JobData>(job: QueueJob<T>, error?: string): QueueJob<T> {
  return {
    ...job,
    status: "pending",
    processingStartedAt: undefined,
    error,
  }
}

function toFailedJob<T extends JobData>(job: QueueJob<T>, error: string): QueueJob<T> {
  return {
    ...job,
    status: "failed",
    processingStartedAt: undefined,
    error,
  }
}

export function computeRetryDelayMs(attempt: number): number {
  const exponent = Math.max(0, attempt - 1)
  const base = Math.min(RETRY_BACKOFF_BASE_MS * 2 ** exponent, RETRY_BACKOFF_MAX_MS)
  const jitter = Math.floor(Math.random() * base * 0.2)
  return Math.min(base + jitter, RETRY_BACKOFF_MAX_MS)
}

function resolveProcessingTimeout(timeoutMs?: number): number {
  return typeof timeoutMs === "number" && Number.isFinite(timeoutMs) && timeoutMs >= 1000
    ? Math.trunc(timeoutMs)
    : DEFAULT_PROCESSING_TIMEOUT_MS
}

// ✅ Sentry rate limiting
const sentryRateLimiter = new Map<string, number>()
const SENTRY_RATE_LIMIT_WINDOW = 60000 // 1 minute
const SENTRY_MAX_EVENTS_PER_WINDOW = 10

function shouldSendToSentry(queueName: string): boolean {
  const now = Date.now()
  const key = `dlq:${queueName}`

  // Reset counter if window expired
  const windowStart = Math.floor(now / SENTRY_RATE_LIMIT_WINDOW) * SENTRY_RATE_LIMIT_WINDOW
  const currentWindowKey = `${key}:${windowStart}`

  const count = sentryRateLimiter.get(currentWindowKey) || 0

  if (count >= SENTRY_MAX_EVENTS_PER_WINDOW) {
    return false
  }

  sentryRateLimiter.set(currentWindowKey, count + 1)

  // Cleanup old entries
  for (const [k] of sentryRateLimiter.entries()) {
    if (k.startsWith(key) && k !== currentWindowKey) {
      sentryRateLimiter.delete(k)
    }
  }

  return true
}

async function generateJobId(queueName: string): Promise<string> {
  const counter = await redis.incr(`${QUEUE_PREFIX}${queueName}:counter`)
  return `${queueName}:${Date.now()}:${counter}`
}

/**
 * Moves delayed jobs whose due time has passed into the pending list (atomic, safe to run
 * concurrently from several workers and the cron route).
 */
export async function promoteDueDelayedJobs(
  queueName: string,
  limit: number = DELAYED_PROMOTION_BATCH
): Promise<number> {
  const keys = queueKeys(queueName)
  const promoted = await redis.eval(
    PROMOTE_DELAYED_SCRIPT,
    [keys.delayedKey, keys.queueKey],
    [String(Date.now()), String(Math.max(1, Math.trunc(limit)))]
  )
  const count = Number(promoted) || 0
  if (count > 0) {
    logger.debug({ queue: queueName, count }, "Promoted due delayed jobs")
  }
  return count
}

/** By queue name: settles the data of a job whose worker died on the last attempt, as nothing runs it again. */
const abandonedJobHandlers = new Map<string, (data: JobData) => Promise<void>>()

export async function requeueTimedOutProcessingJobs<T extends JobData>(
  queueName: string,
  timeoutMs: number = DEFAULT_PROCESSING_TIMEOUT_MS,
  maxJobs: number = 50
): Promise<number> {
  const keys = queueKeys(queueName)
  const effectiveTimeoutMs = resolveProcessingTimeout(timeoutMs)
  // LPUSH adds to the head, so the oldest processing entries live at the tail.
  const processingJobs = await redis.lrange(keys.processingKey, -maxJobs, -1)
  const now = Date.now()
  let recoveredCount = 0

  for (const processingJobString of processingJobs) {
    if (typeof processingJobString !== "string") {
      continue
    }

    const processingJob = parseQueueJob<T>(processingJobString)
    if (!processingJob) {
      await redis.lrem(keys.processingKey, 1, processingJobString)
      logger.warn({ queue: queueName }, "Removed malformed processing job")
      continue
    }

    const processingStartedAt = processingJob.processingStartedAt ?? processingJob.createdAt
    if (now - processingStartedAt < effectiveTimeoutMs) {
      continue
    }

    const leaseKey = leaseKeyFor(queueName, processingJob.id)
    const exhausted =
      processingJob.status === "processing" && processingJob.attempts >= processingJob.maxAttempts

    if (exhausted) {
      const errorMessage = processingJob.error ?? "processing_timeout"
      const failedJob = toFailedJob(processingJob, errorMessage)
      const moved = await redis.eval(
        RECOVER_SCRIPT,
        [keys.processingKey, keys.failedKey, leaseKey],
        [processingJobString, JSON.stringify(failedJob), String(FAILED_LIST_MAX_LENGTH)]
      )
      if (Number(moved) === 1) {
        await sendToDLQ(queueName, failedJob, errorMessage)
        logger.error(
          { queue: queueName, jobId: processingJob.id, attempts: processingJob.attempts },
          "Abandoned processing job exhausted its attempts, moved to failed"
        )
        await abandonedJobHandlers.get(queueName)?.(failedJob.data).catch((err: unknown) => {
          logger.error({ err, queue: queueName, jobId: processingJob.id }, "Abandoned job handler failed")
        })
      }
      continue
    }

    const recoveredJob = toPendingJob(processingJob, processingJob.error)
    const moved = await redis.eval(
      RECOVER_SCRIPT,
      [keys.processingKey, keys.queueKey, leaseKey],
      [processingJobString, JSON.stringify(recoveredJob), "0"]
    )
    if (Number(moved) !== 1) {
      // Lease still alive (job is running) or entry already handled elsewhere.
      continue
    }
    recoveredCount += 1

    logger.warn(
      {
        queue: queueName,
        jobId: processingJob.id,
        processingStartedAt,
        timeoutMs: effectiveTimeoutMs,
      },
      "Recovered stale processing job"
    )
  }

  return recoveredCount
}

function startLeaseHeartbeat(
  queueName: string,
  jobId: string,
  leaseKey: string,
  leaseTtlMs: number
): () => void {
  const intervalMs = Math.max(1000, Math.floor(leaseTtlMs / 3))
  const maxLifetimeMs = Math.max(leaseTtlMs * 3, MAX_LEASE_LIFETIME_MS)
  const startedAt = Date.now()

  const timer = setInterval(() => {
    if (Date.now() - startedAt > maxLifetimeMs) {
      clearInterval(timer)
      logger.warn({ queue: queueName, jobId }, "Job exceeded max lease lifetime, heartbeat stopped")
      return
    }
    redis
      .pexpire(leaseKey, leaseTtlMs)
      .then((renewed) => {
        if (renewed === 0) {
          logger.warn({ queue: queueName, jobId }, "Job lease lost while processing")
        }
      })
      .catch((err) => {
        logger.warn({ err, queue: queueName, jobId }, "Failed to renew job lease")
      })
  }, intervalMs)

  if (typeof timer.unref === "function") {
    timer.unref()
  }

  return () => clearInterval(timer)
}

async function handleJobFailure<T extends JobData>(params: {
  queueName: string
  processingJob: QueueJob<T>
  processingJobString: string
  leaseKey: string
  completedSteps: Set<string>
  err: unknown
}): Promise<ProcessOutcome> {
  const { queueName, processingJob, processingJobString, leaseKey, completedSteps, err } = params
  const keys = queueKeys(queueName)
  const errorMessage = err instanceof Error ? err.message : String(err)
  const deferred = err instanceof JobDeferredError

  if (deferred || processingJob.attempts < processingJob.maxAttempts) {
    const delayMs = deferred ? err.delayMs : computeRetryDelayMs(processingJob.attempts)
    const pendingJob: QueueJob<T> = {
      ...toPendingJob(processingJob, errorMessage),
      attempts: deferred ? processingJob.attempts - 1 : processingJob.attempts,
      completedSteps: completedSteps.size > 0 ? Array.from(completedSteps) : undefined,
    }
    const moved = await redis.eval(
      RETRY_SCRIPT,
      [keys.processingKey, leaseKey, keys.delayedKey],
      [processingJobString, JSON.stringify(pendingJob), String(Date.now() + delayMs)]
    )
    if (Number(moved) !== 1) {
      logger.warn(
        { queue: queueName, jobId: processingJob.id },
        "Failed job was already recovered by another process; retry not scheduled twice"
      )
      return "skipped"
    }
    if (deferred) {
      logger.debug({ jobId: processingJob.id, queue: queueName, delayMs, reason: errorMessage }, "Job deferred")
      return "retried"
    }
    logger.warn({
      err,
      jobId: processingJob.id,
      queue: queueName,
      attempt: processingJob.attempts,
      maxAttempts: processingJob.maxAttempts,
      retryInMs: delayMs,
    }, "Job failed, will retry")
    return "retried"
  }

  const failedJob = toFailedJob(processingJob, errorMessage)
  const moved = await redis.eval(
    MOVE_TO_LIST_SCRIPT,
    [keys.processingKey, leaseKey, keys.failedKey],
    [processingJobString, JSON.stringify(failedJob), String(FAILED_LIST_MAX_LENGTH)]
  )
  if (Number(moved) === 1) {
    // ✅ Send to Dead Letter Queue with alerting
    await sendToDLQ(queueName, failedJob, errorMessage)
  }
  logger.error({ err, jobId: processingJob.id, queue: queueName }, "Job failed permanently")
  return "failed"
}

/**
 * Claims one job atomically (pending -> processing), runs it under a renewable lease and
 * settles it (complete / delayed retry with backoff / failed + DLQ).
 */
async function claimAndProcessJob<T extends JobData>(
  queueName: string,
  processor: JobProcessor<T>,
  processingTimeoutMs?: number
): Promise<ProcessOutcome> {
  const keys = queueKeys(queueName)
  const leaseTtlMs = resolveProcessingTimeout(processingTimeoutMs)

  const claimed = await redis.eval(CLAIM_SCRIPT, [keys.queueKey, keys.processingKey], [])
  if (typeof claimed !== "string" || claimed.length === 0) {
    return "empty"
  }

  const job = parseQueueJob<T>(claimed)
  if (!job) {
    await redis.eval(
      MOVE_TO_LIST_SCRIPT,
      [keys.processingKey, leaseKeyFor(queueName, "__malformed__"), keys.failedKey],
      [claimed, claimed, String(FAILED_LIST_MAX_LENGTH)]
    )
    logger.error({ queue: queueName }, "Malformed job moved to failed list")
    return "skipped"
  }

  let processingJob = toProcessingJob(job)
  let processingJobString = JSON.stringify(processingJob)
  const leaseKey = leaseKeyFor(queueName, processingJob.id)

  const marked = await redis.eval(
    MARK_PROCESSING_SCRIPT,
    [keys.processingKey, leaseKey],
    [claimed, processingJobString, String(leaseTtlMs)]
  )
  if (Number(marked) !== 1) {
    logger.warn({ queue: queueName, jobId: processingJob.id }, "Claimed job vanished before processing, skipping")
    return "skipped"
  }

  const completedSteps = new Set<string>(Array.isArray(job.completedSteps) ? job.completedSteps : [])
  const context: JobContext = {
    jobId: processingJob.id,
    queuedAt: processingJob.createdAt,
    attempt: processingJob.attempts,
    maxAttempts: processingJob.maxAttempts,
    isFinalAttempt: processingJob.attempts >= processingJob.maxAttempts,
    isStepCompleted: (step) => completedSteps.has(step),
    markStepCompleted: async (step) => {
      completedSteps.add(step)
      const nextJob: QueueJob<T> = { ...processingJob, completedSteps: Array.from(completedSteps) }
      const nextJobString = JSON.stringify(nextJob)
      try {
        const swapped = await redis.eval(
          MARK_PROCESSING_SCRIPT,
          [keys.processingKey, leaseKey],
          [processingJobString, nextJobString, String(leaseTtlMs)]
        )
        if (Number(swapped) === 1) {
          processingJob = nextJob
          processingJobString = nextJobString
        }
      } catch (err) {
        // The step itself succeeded; it is still remembered in memory for a normal retry.
        logger.warn({ err, queue: queueName, jobId: nextJob.id, step }, "Failed to persist completed job step")
      }
    },
  }

  const stopHeartbeat = startLeaseHeartbeat(queueName, processingJob.id, leaseKey, leaseTtlMs)
  try {
    await processor(processingJob.data, context)
  } catch (err) {
    stopHeartbeat()
    return handleJobFailure({
      queueName,
      processingJob,
      processingJobString,
      leaseKey,
      completedSteps,
      err,
    })
  }
  stopHeartbeat()

  try {
    await redis.eval(
      COMPLETE_SCRIPT,
      [keys.processingKey, leaseKey, keys.completedCountKey],
      [processingJobString]
    )
  } catch (err) {
    // At-least-once: if this fails the lease expires and the job may be re-run after recovery.
    logger.error({ err, queue: queueName, jobId: processingJob.id }, "Failed to mark job completed")
  }

  logger.debug({ jobId: processingJob.id, queue: queueName }, "Job completed successfully")
  return "completed"
}

const lastRecoveryRunAt = new Map<string, number>()

async function maybeRecoverTimedOutJobs<T extends JobData>(queueName: string, timeoutMs?: number) {
  const now = Date.now()
  const lastRun = lastRecoveryRunAt.get(queueName) ?? 0
  if (now - lastRun < RECOVERY_INTERVAL_MS) return
  lastRecoveryRunAt.set(queueName, now)
  await requeueTimedOutProcessingJobs<T>(queueName, resolveProcessingTimeout(timeoutMs))
}

export function createQueue<T extends JobData>(
  name: string,
  options?: { onAbandoned?: (data: T) => Promise<void> }
) {
  const { queueKey, processingKey, failedKey, delayedKey, completedCountKey } = queueKeys(name)
  if (options?.onAbandoned) {
    abandonedJobHandlers.set(name, options.onAbandoned as (data: JobData) => Promise<void>)
  }

  return {
    name,

    add: async (jobName: string, data: T, options?: { delay?: number; maxAttempts?: number }): Promise<QueueJob<T>> => {
      const jobId = await generateJobId(name)
      const job: QueueJob<T> = {
        id: jobId,
        data,
        createdAt: Date.now(),
        attempts: 0,
        maxAttempts: options?.maxAttempts ?? DEFAULT_MAX_ATTEMPTS,
        status: 'pending',
      }

      try {
        const jobString = JSON.stringify(job)

        if (options?.delay && options.delay > 0) {
          await redis.zadd(delayedKey, {
            score: Date.now() + options.delay,
            member: jobString
          })
        } else {
          await redis.lpush(queueKey, jobString)
        }

        logger.debug({ jobId, queue: name, jobName }, "Job added to queue")
        return job
      } catch (err) {
        logger.error({ err, jobName, queue: name }, "Failed to add job to queue")
        throw err
      }
    },

    addBulk: async (jobs: { name: string; data: T }[]): Promise<QueueJob<T>[]> => {
      const results: QueueJob<T>[] = []
      for (const job of jobs) {
        const result = await createQueue<T>(name).add(job.name, job.data)
        results.push(result)
      }
      return results
    },

    getJob: async (jobId: string): Promise<QueueJob<T> | null> => {
      const jobData = await redis.hget(`${queueKey}:jobs`, jobId)
      if (!jobData) return null
      return typeof jobData === "string" ? parseQueueJob<T>(jobData) : null
    },

    getStats: async () => {
      const [pending, processing, failed, completed, delayed] = await Promise.all([
        redis.llen(queueKey),
        redis.llen(processingKey),
        redis.llen(failedKey),
        redis.get(completedCountKey),
        redis.zcard(delayedKey),
      ])
      return {
        pending: pending || 0,
        processing: processing || 0,
        failed: failed || 0,
        delayed: delayed || 0,
        completed: Number(completed) || 0,
      }
    },

    /**
     * Processes at most one job. Returns true when a job was taken from the queue
     * (completed, retried or failed), false when the queue was empty or an error occurred.
     */
    processNext: async (processor: JobProcessor<T>, options?: ProcessNextOptions): Promise<boolean> => {
      try {
        await maybeRecoverTimedOutJobs<T>(name, options?.processingTimeoutMs)
        await promoteDueDelayedJobs(name)
        const outcome = await claimAndProcessJob<T>(name, processor, options?.processingTimeoutMs)
        return outcome !== "empty"
      } catch (err) {
        logger.error({ err, queue: name }, "Error processing queue")
        return false
      }
    },

    retryFailed: async (): Promise<number> => {
      let retried = 0
      const failedJobs = await redis.lrange(failedKey, 0, -1)

      for (const jobStr of failedJobs) {
        if (typeof jobStr !== "string") {
          continue
        }

        const job = parseQueueJob<T>(jobStr)
        if (!job) {
          continue
        }

        job.attempts = 0
        job.status = 'pending'
        job.processingStartedAt = undefined
        job.error = undefined

        await redis.lrem(failedKey, 1, jobStr)
        await redis.lpush(queueKey, JSON.stringify(job))
        retried++
      }

      return retried
    },

    clean: async (): Promise<void> => {
      await redis.del(queueKey)
      await redis.del(processingKey)
      await redis.del(failedKey)
      await redis.del(delayedKey)
      await redis.del(completedCountKey)
    },
  }
}

export function createWorker<T extends JobData>(
  name: string,
  processor: JobProcessor<T>,
  options?: WorkerOptions
) {
  const queue = createQueue<T>(name)
  const pollInterval = options?.pollInterval ?? 1000
  const batchSize = options?.batchSize ?? 5
  const useBlocking = options?.useBlocking ?? true // ✅ Default to blocking
  const processingTimeoutMs = resolveProcessingTimeout(options?.processingTimeoutMs)
  const processNextOptions: ProcessNextOptions = { processingTimeoutMs }
  let isRunning = false
  let pollTimer: NodeJS.Timeout | null = null
  let inFlight: Promise<unknown> | null = null

  const trackInFlight = async <R>(run: Promise<R>): Promise<R> => {
    inFlight = run
    try {
      return await run
    } finally {
      inFlight = null
    }
  }

  // "Blocking" worker loop (claim -> process, adaptive sleep when idle)
  const EMPTY_QUEUE_DELAY_MS = 2000
  const EMPTY_QUEUE_MAX_DELAY_MS = 10000
  const processJobsBlocking = async () => {
    let consecutiveErrors = 0
    let emptyDelayMs = EMPTY_QUEUE_DELAY_MS
    let lastRecoveryAt = 0
    const MAX_CONSECUTIVE_ERRORS = 5

    while (isRunning) {
      try {
        const now = Date.now()
        if (now - lastRecoveryAt >= RECOVERY_INTERVAL_MS) {
          lastRecoveryAt = now
          await requeueTimedOutProcessingJobs<T>(name, processingTimeoutMs)
        }

        // Delayed jobs (time-based automations, wait_delay, workflow waits, webhook retries,
        // job retries with backoff) only become runnable once promoted.
        await promoteDueDelayedJobs(name)

        if (!isRunning) break

        const outcome = await trackInFlight(claimAndProcessJob<T>(name, processor, processingTimeoutMs))
        consecutiveErrors = 0

        if (outcome === "empty") {
          await new Promise(resolve => setTimeout(resolve, emptyDelayMs))
          emptyDelayMs = Math.min(emptyDelayMs + 1000, EMPTY_QUEUE_MAX_DELAY_MS)
          continue
        }
        emptyDelayMs = EMPTY_QUEUE_DELAY_MS
      } catch (err) {
        if (!isRunning) break // Shutting down

        consecutiveErrors++
        logger.error({ err, queue: name, consecutiveErrors }, "Worker error during blocking processing")

        // ✅ Exponential backoff on consecutive errors
        if (consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
          logger.error(
            { queue: name, consecutiveErrors },
            "Too many consecutive errors, keeping worker alive with backoff"
          )
        }

        const backoffDelay = Math.min(1000 * Math.pow(2, consecutiveErrors - 1), 30000)
        await new Promise(resolve => setTimeout(resolve, backoffDelay))
      }
    }
  }

  // ✅ Polling worker (fallback, less efficient)
  const processJobsPolling = async () => {
    if (!isRunning) return

    try {
      let processed = 0
      while (processed < batchSize && isRunning) {
        const didProcess = await trackInFlight(queue.processNext(processor, processNextOptions))
        if (!didProcess) break
        processed++
      }
    } catch (err) {
      logger.error({ err, queue: name }, "Worker error during processing")
    }

    if (isRunning) {
      pollTimer = setTimeout(processJobsPolling, pollInterval)
    }
  }

  return {
    start: () => {
      if (isRunning) return
      isRunning = true
      logger.info({ queue: name, mode: useBlocking ? 'blocking' : 'polling' }, "Worker started")

      if (useBlocking) {
        void processJobsBlocking()
      } else {
        void processJobsPolling()
      }
    },

    stop: () => {
      isRunning = false
      if (pollTimer) {
        clearTimeout(pollTimer)
        pollTimer = null
      }
      logger.info({ queue: name }, "Worker stopped")
    },

    isRunning: () => isRunning,

    /** Stops claiming new jobs and resolves once the job that is running now has settled. */
    close: async (): Promise<void> => {
      isRunning = false
      if (pollTimer) {
        clearTimeout(pollTimer)
        pollTimer = null
      }
      await inFlight?.catch(() => undefined)
    },
  }
}

export async function processQueueOnce<T extends JobData>(
  queueName: string,
  processor: JobProcessor<T>,
  maxJobs: number = 10,
  processingTimeoutMs?: number
): Promise<number> {
  const effectiveTimeoutMs = resolveProcessingTimeout(processingTimeoutMs)
  let processed = 0

  await requeueTimedOutProcessingJobs<T>(queueName, effectiveTimeoutMs)
  await promoteDueDelayedJobs(queueName)

  for (let i = 0; i < maxJobs; i++) {
    let outcome: ProcessOutcome
    try {
      outcome = await claimAndProcessJob<T>(queueName, processor, effectiveTimeoutMs)
    } catch (err) {
      logger.error({ err, queue: queueName }, "Error processing queue")
      break
    }
    if (outcome === "empty") break
    if (outcome === "completed") processed++
  }

  return processed
}

export const createBullWorker = createWorker

export const emailQueue = createQueue<{
  to: string
  subject: string
  html: string
  from?: string
}>("email")

export const webhookQueue = createQueue<{
  url: string
  payload: unknown
  headers?: Record<string, string>
}>("webhook")

export const automationQueue = createQueue<{
  ruleId: string
  workspaceId: string
  entityType: string
  entityId: string
  trigger: string
  payload: Record<string, unknown>
}>("automation")

export const telegramMediaQueue = createQueue<{
  channelAccountId: string
  workspaceId: string
  conversationId: string
  messageId: string
  fileId: string
  fileName: string
  mediaType: string
  /** Provider-reported size in bytes (when known) so oversized files are rejected before download. */
  fileSize?: number
}>("telegram-media")

function dlqDedupeKey(queueName: string, jobId: string): string {
  return `${DLQ_PREFIX}${queueName}:ids:${jobId}`
}

// ✅ Dead Letter Queue (DLQ) with Sentry alerting, O(1) duplicate prevention and a length cap
async function sendToDLQ<T extends JobData>(queueName: string, job: QueueJob<T>, error: string) {
  const dlqKey = `${DLQ_PREFIX}${queueName}`

  try {
    const firstSeen = await redis.set(dlqDedupeKey(queueName, job.id), "1", {
      ex: DLQ_DEDUPE_TTL_SECONDS,
      nx: true,
    })
    if (firstSeen !== "OK") {
      logger.warn({ queue: queueName, jobId: job.id }, "Job already in DLQ, skipping duplicate")
      return
    }

    const dlqEntry = {
      ...job,
      dlqTimestamp: Date.now(),
      originalQueue: queueName,
      finalError: error,
    }

    await redis.lpush(dlqKey, JSON.stringify(dlqEntry))
    await redis.ltrim(dlqKey, 0, DLQ_MAX_LENGTH - 1)

    // ✅ Send alert to Sentry with rate limiting
    if (shouldSendToSentry(queueName)) {
      Sentry.captureException(new Error(`Job failed permanently: ${queueName}`), {
        level: 'error',
        tags: {
          queue: queueName,
          jobId: job.id,
          attempts: job.attempts,
        },
        extra: {
          jobData: job.data,
          error,
          createdAt: job.createdAt,
        },
      })
    } else {
      logger.warn({ queue: queueName, jobId: job.id }, "Sentry rate limit reached, skipping alert")
    }

    logger.error({
      queue: queueName,
      jobId: job.id,
      error
    }, "Job sent to Dead Letter Queue")
  } catch (err) {
    logger.error({ err, queue: queueName, jobId: job.id }, "Failed to send job to DLQ")
  }
}

// ✅ Get DLQ stats
export async function getDLQStats(queueName: string) {
  const dlqKey = `${DLQ_PREFIX}${queueName}`
  const count = await redis.llen(dlqKey)

  return {
    queue: queueName,
    count,
  }
}

// ✅ Get DLQ entries
export async function getDLQEntries<T extends JobData>(queueName: string, limit: number = 10): Promise<QueueJob<T>[]> {
  const dlqKey = `${DLQ_PREFIX}${queueName}`
  const entries = await redis.lrange(dlqKey, 0, limit - 1)

  return entries.map(entry => {
    return typeof entry === "string" ? parseQueueJob<T>(entry) : null
  }).filter((e): e is QueueJob<T> => e !== null)
}

// ✅ Retry from DLQ
export async function retryFromDLQ<T extends JobData>(queueName: string, jobId: string): Promise<boolean> {
  const dlqKey = `${DLQ_PREFIX}${queueName}`
  const queueKey = `${QUEUE_PREFIX}${queueName}`

  // DLQ is capped at DLQ_MAX_LENGTH entries, so this scan is bounded.
  const entries = await redis.lrange(dlqKey, 0, DLQ_MAX_LENGTH - 1)

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]
    if (typeof entry !== "string") {
      continue
    }

    const job = parseQueueJob<T>(entry)
    if (!job || job.id !== jobId) {
      continue
    }

    // Reset job for retry
    job.attempts = 0
    job.status = 'pending'
    job.processingStartedAt = undefined
    job.error = undefined

    // Remove from DLQ
    const removed = await redis.lrem(dlqKey, 1, entry)
    if (removed === 0) {
      return false
    }
    await redis.del(dlqDedupeKey(queueName, jobId))

    // Add back to queue
    await redis.lpush(queueKey, JSON.stringify(job))

    logger.info({ queue: queueName, jobId }, "Job retried from DLQ")
    return true
  }

  return false
}

// ✅ Clear DLQ
export async function clearDLQ(queueName: string): Promise<number> {
  const dlqKey = `${DLQ_PREFIX}${queueName}`
  const count = await redis.llen(dlqKey)
  await redis.del(dlqKey)

  logger.info({ queue: queueName, count }, "DLQ cleared")
  return count
}
