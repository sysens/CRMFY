import { logger } from "./logger"
import { telegramCircuitBreaker, CircuitState } from "./circuit-breaker"

interface RetryOptions {
  maxRetries?: number
  initialDelay?: number
  maxDelay?: number
  backoffMultiplier?: number
  retryableErrors?: string[]
}

function isRetryableError(error: unknown, retryableErrors: string[]): boolean {
  if (!(error instanceof Error)) return false
  
  const message = error.message.toLowerCase()
  const defaultRetryable = [
    'timeout', 'network', 'econnreset', 'econnrefused', 
    'etimedout', 'flood_wait', 'internal', 'service_unavailable'
  ]
  
  const allRetryable = [...defaultRetryable, ...retryableErrors]
  return allRetryable.some(pattern => message.includes(pattern))
}

function getFloodWaitTime(error: unknown): number | null {
  if (!(error instanceof Error)) return null
  const match = error.message.match(/FLOOD_WAIT_(\d+)/)
  return match ? parseInt(match[1]) * 1000 : null
}

export async function retryWithBackoff<T>(
  fn: () => Promise<T>,
  options: RetryOptions = {}
): Promise<T> {
  const {
    maxRetries = 5,
    initialDelay = 1000,
    maxDelay = 30000,
    backoffMultiplier = 2,
    retryableErrors = []
  } = options

  let lastError: Error | null = null

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      if (telegramCircuitBreaker.getState() === CircuitState.OPEN) {
        throw new Error("Circuit breaker is OPEN for telegram-api")
      }
      return await telegramCircuitBreaker.execute(fn)
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error))
      
      if (attempt === maxRetries) throw lastError
      
      if (
        lastError.message.toLowerCase().includes('circuit breaker is open') ||
        !isRetryableError(error, retryableErrors)
      ) {
        logger.warn({ error: lastError.message }, "Non-retryable error")
        throw lastError
      }
      
      const floodWaitTime = getFloodWaitTime(error)
      let delay: number
      
      if (floodWaitTime) {
        delay = floodWaitTime
        logger.warn({ attempt, maxRetries, floodWaitTime: floodWaitTime / 1000 }, "Flood wait")
      } else {
        const baseDelay = Math.min(
          initialDelay * Math.pow(backoffMultiplier, attempt - 1),
          maxDelay
        )
        // ✅ Wider jitter range (30-100%) to prevent thundering herd
        const jitter = 0.3 + Math.random() * 0.7
        delay = Math.floor(baseDelay * jitter)
      }

      logger.warn({ attempt, maxRetries, delay, error: lastError.message }, "Retrying")
      await new Promise((resolve) => setTimeout(resolve, delay))
    }
  }

  throw lastError || new Error("Retry failed")
}

export async function publishWithRetry(
  publisher: {
    publish: (channel: string, message: string) => Promise<number | void>
  } | null | undefined,
  channel: string,
  message: string,
  options?: RetryOptions
): Promise<void> {
  await retryWithBackoff(
    async () => {
      if (!publisher) throw new Error("Publisher not available")
      await publisher.publish(channel, message)
    },
    options
  )
}
