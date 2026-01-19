import { logger } from "./logger"
import { redis } from "./redis"

type JobData = Record<string, unknown>
type JobProcessor<T> = (data: T) => Promise<void>

interface QueueJob<T> {
  id: string
  data: T
  createdAt: number
  attempts: number
  maxAttempts: number
  status: 'pending' | 'processing' | 'completed' | 'failed'
  error?: string
}

const QUEUE_PREFIX = "queue:"
const PROCESSING_TIMEOUT = 30000
const DEFAULT_MAX_ATTEMPTS = 3

async function generateJobId(queueName: string): Promise<string> {
  const counter = await redis.incr(`${QUEUE_PREFIX}${queueName}:counter`)
  return `${queueName}:${Date.now()}:${counter}`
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
      try {
        return typeof jobData === 'string' ? JSON.parse(jobData) : jobData as QueueJob<T>
      } catch {
        return null
      }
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

    processNext: async (processor: JobProcessor<T>): Promise<boolean> => {
      try {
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

        const jobString = await redis.lmove(queueKey, processingKey, "right", "left")
        if (!jobString) return false

        let job: QueueJob<T>
        try {
          job = typeof jobString === 'string' ? JSON.parse(jobString) : jobString as QueueJob<T>
        } catch {
          logger.error({ jobString }, "Failed to parse job from queue")
          return false
        }

        job.attempts++
        job.status = 'processing'

        try {
          await processor(job.data)
          
          job.status = 'completed'
          await redis.lrem(processingKey, 1, jobString)
          await redis.incr(`${completedKey}:count`)
          
          logger.debug({ jobId: job.id, queue: name }, "Job completed successfully")
          return true
        } catch (err) {
          job.error = err instanceof Error ? err.message : String(err)
          
          if (job.attempts < job.maxAttempts) {
            job.status = 'pending'
            const updatedJobString = JSON.stringify(job)
            await redis.lrem(processingKey, 1, jobString)
            await redis.lpush(queueKey, updatedJobString)
            logger.warn({ 
              err, 
              jobId: job.id, 
              queue: name, 
              attempt: job.attempts,
              maxAttempts: job.maxAttempts 
            }, "Job failed, will retry")
          } else {
            job.status = 'failed'
            const failedJobString = JSON.stringify(job)
            await redis.lrem(processingKey, 1, jobString)
            await redis.lpush(failedKey, failedJobString)
            logger.error({ err, jobId: job.id, queue: name }, "Job failed permanently")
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
        try {
          const job: QueueJob<T> = typeof jobStr === 'string' ? JSON.parse(jobStr) : jobStr as QueueJob<T>
          job.attempts = 0
          job.status = 'pending'
          job.error = undefined
          
          await redis.lrem(failedKey, 1, jobStr)
          await redis.lpush(queueKey, JSON.stringify(job))
          retried++
        } catch {
          continue
        }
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
  options?: { pollInterval?: number; batchSize?: number }
) {
  const queue = createQueue<T>(name)
  const pollInterval = options?.pollInterval ?? 1000
  const batchSize = options?.batchSize ?? 5
  let isRunning = false
  let pollTimer: NodeJS.Timeout | null = null

  const processJobs = async () => {
    if (!isRunning) return

    try {
      let processed = 0
      while (processed < batchSize && isRunning) {
        const didProcess = await queue.processNext(processor)
        if (!didProcess) break
        processed++
      }
    } catch (err) {
      logger.error({ err, queue: name }, "Worker error during processing")
    }

    if (isRunning) {
      pollTimer = setTimeout(processJobs, pollInterval)
    }
  }

  return {
    start: () => {
      if (isRunning) return
      isRunning = true
      logger.info({ queue: name }, "Worker started")
      processJobs()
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
  maxJobs: number = 10
): Promise<number> {
  const queue = createQueue<T>(queueName)
  let processed = 0

  for (let i = 0; i < maxJobs; i++) {
    const didProcess = await queue.processNext(processor)
    if (didProcess) {
      processed++
    } else {
      break
    }
  }

  return processed
}

export const createBullWorker = createWorker

export const telegramMediaQueue = createQueue<{
  channelAccountId: string
  workspaceId: string
  conversationId: string
  messageId: string
  fileId: string
  fileName: string
  mediaType: string
  botToken: string
}>("telegram-media")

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
