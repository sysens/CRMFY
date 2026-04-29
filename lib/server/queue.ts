import { logger } from "./logger"
import { redis } from "./redis"
import * as Sentry from "@sentry/nextjs"

type JobData = Record<string, unknown>
type JobProcessor<T> = (data: T) => Promise<void>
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
}

const QUEUE_PREFIX = "queue:"
const PROCESSING_TIMEOUT = 30000
const DEFAULT_MAX_ATTEMPTS = 3
const DLQ_PREFIX = "dlq:"

function parseQueueJob<T extends JobData>(jobString: string): QueueJob<T> | null {
  try {
    return JSON.parse(jobString) as QueueJob<T>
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

export async function requeueTimedOutProcessingJobs<T extends JobData>(
  queueName: string,
  timeoutMs: number = PROCESSING_TIMEOUT,
  maxJobs: number = 50
): Promise<number> {
  const queueKey = `${QUEUE_PREFIX}${queueName}`
  const processingKey = `${queueKey}:processing`
  const processingJobs = await redis.lrange(processingKey, 0, maxJobs - 1)
  const now = Date.now()
  let recoveredCount = 0

  for (const processingJobString of processingJobs) {
    if (typeof processingJobString !== "string") {
      continue
    }

    const processingJob = parseQueueJob<T>(processingJobString)
    if (!processingJob) {
      await redis.lrem(processingKey, 1, processingJobString)
      logger.warn({ queue: queueName }, "Removed malformed processing job")
      continue
    }

    const processingStartedAt = processingJob.processingStartedAt ?? processingJob.createdAt
    if (now - processingStartedAt < timeoutMs) {
      continue
    }

    const recoveredJob = toPendingJob(processingJob, processingJob.error)
    await redis.lrem(processingKey, 1, processingJobString)
    await redis.lpush(queueKey, JSON.stringify(recoveredJob))
    recoveredCount += 1

    logger.warn(
      {
        queue: queueName,
        jobId: processingJob.id,
        processingStartedAt,
        timeoutMs,
      },
      "Recovered stale processing job"
    )
  }

  return recoveredCount
}

export function createQueue<T extends JobData>(name: string) {
  const queueKey = `${QUEUE_PREFIX}${name}`
  const processingKey = `${queueKey}:processing`
  const failedKey = `${queueKey}:failed`
  const completedKey = `${queueKey}:completed`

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
          await redis.zadd(`${queueKey}:delayed`, { 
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
      const [pending, processing, failed, completed] = await Promise.all([
        redis.llen(queueKey),
        redis.llen(processingKey),
        redis.llen(failedKey),
        redis.get(`${completedKey}:count`),
      ])
      return {
        pending: pending || 0,
        processing: processing || 0,
        failed: failed || 0,
        completed: Number(completed) || 0,
      }
    },

    processNext: async (processor: JobProcessor<T>, options?: ProcessNextOptions): Promise<boolean> => {
      try {
        await requeueTimedOutProcessingJobs<T>(name, options?.processingTimeoutMs)

        const delayedJobs = await redis.zrange(
          `${queueKey}:delayed`,
          0,
          Date.now(),
          { byScore: true, offset: 0, count: 10 }
        )
        
        for (const jobStr of delayedJobs) {
          await redis.zrem(`${queueKey}:delayed`, jobStr)
          await redis.lpush(queueKey, jobStr)
        }

        // Pop first, parse safely, then move to processing
        const jobString = await redis.rpop(queueKey)
        if (!jobString) return false

        if (typeof jobString !== "string") {
          logger.error({ jobString, queue: name }, "Unexpected non-string job in queue")
          return false
        }

        const job = parseQueueJob<T>(jobString)
        if (!job) {
          logger.error({ jobString }, "Failed to parse job from queue")
          return false
        }

        const processingJob = toProcessingJob(job)
        const processingJobString = JSON.stringify(processingJob)
        await redis.lpush(processingKey, processingJobString)

        try {
          await processor(processingJob.data)
          await redis.lrem(processingKey, 1, processingJobString)
          await redis.incr(`${completedKey}:count`)
          
          logger.debug({ jobId: processingJob.id, queue: name }, "Job completed successfully")
          return true
        } catch (err) {
          const errorMessage = err instanceof Error ? err.message : String(err)
          
          if (processingJob.attempts < processingJob.maxAttempts) {
            const updatedJobString = JSON.stringify(toPendingJob(processingJob, errorMessage))
            await redis.lrem(processingKey, 1, processingJobString)
            await redis.lpush(queueKey, updatedJobString)
            logger.warn({ 
              err, 
              jobId: processingJob.id, 
              queue: name, 
              attempt: processingJob.attempts,
              maxAttempts: processingJob.maxAttempts 
            }, "Job failed, will retry")
          } else {
            const failedJob = toFailedJob(processingJob, errorMessage)
            const failedJobString = JSON.stringify(failedJob)
            await redis.lrem(processingKey, 1, processingJobString)
            await redis.lpush(failedKey, failedJobString)
            
            // ✅ Send to Dead Letter Queue with alerting
            await sendToDLQ(name, failedJob, errorMessage)
            
            logger.error({ err, jobId: processingJob.id, queue: name }, "Job failed permanently")
          }
          return false
        }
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
      await redis.del(`${queueKey}:delayed`)
      await redis.del(`${completedKey}:count`)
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
  const processingTimeoutMs = options?.processingTimeoutMs
  const processNextOptions: ProcessNextOptions | undefined =
    processingTimeoutMs === undefined ? undefined : { processingTimeoutMs }
  let isRunning = false
  let pollTimer: NodeJS.Timeout | null = null

  // ✅ Blocking pop worker (event-driven, no polling)
  const EMPTY_QUEUE_DELAY_MS = 2000
  const EMPTY_QUEUE_MAX_DELAY_MS = 10000
  const processJobsBlocking = async () => {
    let consecutiveErrors = 0
    let emptyDelayMs = EMPTY_QUEUE_DELAY_MS
    const MAX_CONSECUTIVE_ERRORS = 5

    while (isRunning) {
      try {
        await requeueTimedOutProcessingJobs<T>(name, processingTimeoutMs)

        if (!isRunning) break

        const jobString = await redis.rpop(`${QUEUE_PREFIX}${name}`)

        if (!jobString) {
          await new Promise(resolve => setTimeout(resolve, emptyDelayMs))
          emptyDelayMs = Math.min(emptyDelayMs + 1000, EMPTY_QUEUE_MAX_DELAY_MS)
          continue
        }
        emptyDelayMs = EMPTY_QUEUE_DELAY_MS

        if (typeof jobString !== "string") {
          logger.error({ jobString, queue: name }, "Unexpected non-string job in queue")
          continue
        }

        const job = parseQueueJob<T>(jobString)
        if (!job) {
          logger.error({ jobString }, "Failed to parse job from queue")
          continue
        }

        // Move to processing queue only after parse succeeds
        const processingJob = toProcessingJob(job)
        const processingJobString = JSON.stringify(processingJob)
        await redis.lpush(`${QUEUE_PREFIX}${name}:processing`, processingJobString)

        // ✅ Check again after operation
        if (!isRunning) {
          // Put job back if we're shutting down
          await redis.lrem(`${QUEUE_PREFIX}${name}:processing`, 1, processingJobString)
          await redis.lpush(`${QUEUE_PREFIX}${name}`, JSON.stringify(toPendingJob(processingJob))).catch(() => {})
          break
        }

        // ✅ Reset error counter on success
        consecutiveErrors = 0

        try {
          await processor(processingJob.data)
          await redis.lrem(`${QUEUE_PREFIX}${name}:processing`, 1, processingJobString)
          await redis.incr(`${QUEUE_PREFIX}${name}:completed:count`)
          
          logger.debug({ jobId: processingJob.id, queue: name }, "Job completed successfully")
        } catch (err) {
          const errorMessage = err instanceof Error ? err.message : String(err)
          
          if (processingJob.attempts < processingJob.maxAttempts) {
            const updatedJobString = JSON.stringify(toPendingJob(processingJob, errorMessage))
            await redis.lrem(`${QUEUE_PREFIX}${name}:processing`, 1, processingJobString)
            await redis.lpush(`${QUEUE_PREFIX}${name}`, updatedJobString)
            logger.warn({ 
              err, 
              jobId: processingJob.id, 
              queue: name, 
              attempt: processingJob.attempts,
              maxAttempts: processingJob.maxAttempts 
            }, "Job failed, will retry")
          } else {
            const failedJob = toFailedJob(processingJob, errorMessage)
            const failedJobString = JSON.stringify(failedJob)
            await redis.lrem(`${QUEUE_PREFIX}${name}:processing`, 1, processingJobString)
            await redis.lpush(`${QUEUE_PREFIX}${name}:failed`, failedJobString)
            
            await sendToDLQ(name, failedJob, errorMessage)
            
            logger.error({ err, jobId: processingJob.id, queue: name }, "Job failed permanently")
          }
        }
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
        const didProcess = await queue.processNext(processor, processNextOptions)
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
        processJobsBlocking()
      } else {
        processJobsPolling()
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
    
    close: () => {
      isRunning = false
      if (pollTimer) {
        clearTimeout(pollTimer)
        pollTimer = null
      }
    },
  }
}

export async function processQueueOnce<T extends JobData>(
  queueName: string,
  processor: JobProcessor<T>,
  maxJobs: number = 10,
  processingTimeoutMs?: number
): Promise<number> {
  const queue = createQueue<T>(queueName)
  let processed = 0
  const processNextOptions: ProcessNextOptions | undefined =
    processingTimeoutMs === undefined ? undefined : { processingTimeoutMs }

  await requeueTimedOutProcessingJobs<T>(queueName, processingTimeoutMs)

  for (let i = 0; i < maxJobs; i++) {
    const didProcess = await queue.processNext(processor, processNextOptions)
    if (didProcess) {
      processed++
    } else {
      break
    }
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
}>("telegram-media")

// ✅ Dead Letter Queue (DLQ) with Sentry alerting and duplicate prevention
async function sendToDLQ<T extends JobData>(queueName: string, job: QueueJob<T>, error: string) {
  const dlqKey = `${DLQ_PREFIX}${queueName}`
  
  try {
    // ✅ Check for duplicates in DLQ
    const existingEntries = await redis.lrange(dlqKey, 0, -1)
    const isDuplicate = existingEntries.some(entry => {
      try {
        const existingJob = typeof entry === 'string' ? JSON.parse(entry) : entry as QueueJob<T>
        return existingJob.id === job.id
      } catch {
        return false
      }
    })
    
    if (isDuplicate) {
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
  
  const entries = await redis.lrange(dlqKey, 0, -1)
  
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
    await redis.lrem(dlqKey, 1, entry)
    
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
