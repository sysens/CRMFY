import { logger } from "./logger"

export enum CircuitState {
  CLOSED = 'CLOSED',
  OPEN = 'OPEN',
  HALF_OPEN = 'HALF_OPEN'
}

interface CircuitBreakerOptions {
  failureThreshold?: number
  successThreshold?: number
  timeout?: number
  resetTimeout?: number
}

export class CircuitBreaker {
  private state: CircuitState = CircuitState.CLOSED
  private failureCount = 0
  private successCount = 0
  private nextAttempt = Date.now()
  
  private readonly failureThreshold: number
  private readonly successThreshold: number
  private readonly timeout: number
  private readonly resetTimeout: number
  
  constructor(
    private readonly name: string,
    options: CircuitBreakerOptions = {}
  ) {
    this.failureThreshold = options.failureThreshold ?? 5
    this.successThreshold = options.successThreshold ?? 2
    this.timeout = options.timeout ?? 60000 // 1 minute
    this.resetTimeout = options.resetTimeout ?? 30000 // 30 seconds
  }
  
  async execute<T>(fn: () => Promise<T>): Promise<T> {
    if (this.state === CircuitState.OPEN) {
      if (Date.now() < this.nextAttempt) {
        throw new Error(`Circuit breaker is OPEN for ${this.name}`)
      }
      
      // Try half-open
      this.state = CircuitState.HALF_OPEN
      logger.info({ name: this.name }, 'Circuit breaker entering HALF_OPEN state')
    }
    
    try {
      const result = await fn()
      this.onSuccess()
      return result
    } catch (error) {
      this.onFailure()
      throw error
    }
  }
  
  private onSuccess() {
    this.failureCount = 0
    
    if (this.state === CircuitState.HALF_OPEN) {
      this.successCount++
      
      if (this.successCount >= this.successThreshold) {
        this.state = CircuitState.CLOSED
        this.successCount = 0
        logger.info({ name: this.name }, 'Circuit breaker CLOSED')
      }
    }
  }
  
  private onFailure() {
    this.failureCount++
    this.successCount = 0
    
    if (this.failureCount >= this.failureThreshold) {
      this.state = CircuitState.OPEN
      this.nextAttempt = Date.now() + this.resetTimeout
      logger.warn({ 
        name: this.name, 
        failureCount: this.failureCount,
        nextAttempt: new Date(this.nextAttempt).toISOString()
      }, 'Circuit breaker OPEN')
    }
  }
  
  getState(): CircuitState {
    return this.state
  }
  
  getFailureCount(): number {
    return this.failureCount
  }
  
  getSuccessCount(): number {
    return this.successCount
  }
  
  reset() {
    this.state = CircuitState.CLOSED
    this.failureCount = 0
    this.successCount = 0
    logger.info({ name: this.name }, 'Circuit breaker manually reset')
  }
  
  // ✅ Metrics
  getMetrics() {
    return {
      name: this.name,
      state: this.state,
      failure_count: this.failureCount,
      success_count: this.successCount,
      next_attempt: this.state === CircuitState.OPEN ? new Date(this.nextAttempt).toISOString() : null
    }
  }
}

// Global circuit breakers
export const telegramCircuitBreaker = new CircuitBreaker('telegram-api', {
  failureThreshold: 5,
  successThreshold: 2,
  resetTimeout: 30000
})

export const redisCircuitBreaker = new CircuitBreaker('redis', {
  failureThreshold: 3,
  successThreshold: 2,
  resetTimeout: 10000
})

