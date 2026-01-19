import { logger } from "./logger"

export type CircuitState = "closed" | "open" | "half-open"

interface CircuitBreakerConfig {
  failureThreshold: number
  successThreshold: number
  timeout: number
  resetTimeout: number
}

interface CircuitStats {
  failures: number
  successes: number
  lastFailure: number
  lastSuccess: number
  state: CircuitState
}

const DEFAULT_CONFIG: CircuitBreakerConfig = {
  failureThreshold: 5,
  successThreshold: 2,
  timeout: 30000,
  resetTimeout: 60000,
}

const circuits = new Map<string, { config: CircuitBreakerConfig; stats: CircuitStats }>()

function getCircuit(name: string, config?: Partial<CircuitBreakerConfig>) {
  if (!circuits.has(name)) {
    circuits.set(name, {
      config: { ...DEFAULT_CONFIG, ...config },
      stats: {
        failures: 0,
        successes: 0,
        lastFailure: 0,
        lastSuccess: 0,
        state: "closed",
      },
    })
  }
  return circuits.get(name)!
}

function updateState(circuit: ReturnType<typeof getCircuit>): void {
  const { config, stats } = circuit
  const now = Date.now()

  if (stats.state === "open") {
    if (now - stats.lastFailure >= config.resetTimeout) {
      stats.state = "half-open"
      stats.successes = 0
      logger.info({ circuit: stats }, "Circuit breaker moved to half-open")
    }
  }
}

function recordSuccess(name: string): void {
  const circuit = getCircuit(name)
  circuit.stats.successes++
  circuit.stats.lastSuccess = Date.now()

  if (circuit.stats.state === "half-open") {
    if (circuit.stats.successes >= circuit.config.successThreshold) {
      circuit.stats.state = "closed"
      circuit.stats.failures = 0
      logger.info({ name }, "Circuit breaker closed after recovery")
    }
  } else if (circuit.stats.state === "closed") {
    circuit.stats.failures = Math.max(0, circuit.stats.failures - 1)
  }
}

function recordFailure(name: string): void {
  const circuit = getCircuit(name)
  circuit.stats.failures++
  circuit.stats.lastFailure = Date.now()

  if (circuit.stats.state === "half-open") {
    circuit.stats.state = "open"
    logger.warn({ name }, "Circuit breaker reopened from half-open")
  } else if (circuit.stats.state === "closed" && circuit.stats.failures >= circuit.config.failureThreshold) {
    circuit.stats.state = "open"
    logger.warn({ name, failures: circuit.stats.failures }, "Circuit breaker opened")
  }
}

export async function withCircuitBreaker<T>(
  name: string,
  fn: () => Promise<T>,
  options?: {
    config?: Partial<CircuitBreakerConfig>
    fallback?: () => T | Promise<T>
  }
): Promise<T> {
  const circuit = getCircuit(name, options?.config)
  updateState(circuit)

  if (circuit.stats.state === "open") {
    logger.debug({ name }, "Circuit breaker is open, skipping request")
    if (options?.fallback) {
      return options.fallback()
    }
    throw new Error(`Circuit breaker ${name} is open`)
  }

  const timeoutMs = circuit.config.timeout
  let timeoutId: NodeJS.Timeout | undefined

  try {
    const result = await Promise.race([
      fn(),
      new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => reject(new Error("Timeout")), timeoutMs)
      }),
    ])
    
    if (timeoutId) clearTimeout(timeoutId)
    recordSuccess(name)
    return result
  } catch (error) {
    if (timeoutId) clearTimeout(timeoutId)
    recordFailure(name)
    
    if (options?.fallback) {
      logger.warn({ name, error }, "Circuit breaker using fallback")
      return options.fallback()
    }
    throw error
  }
}

export function getCircuitState(name: string): CircuitStats | null {
  const circuit = circuits.get(name)
  if (!circuit) return null
  updateState(circuit)
  return { ...circuit.stats }
}

export function resetCircuit(name: string): void {
  circuits.delete(name)
}

export function getAllCircuits(): Record<string, CircuitStats> {
  const result: Record<string, CircuitStats> = {}
  for (const [name, circuit] of circuits) {
    updateState(circuit)
    result[name] = { ...circuit.stats }
  }
  return result
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  options: {
    maxRetries?: number
    initialDelayMs?: number
    maxDelayMs?: number
    backoffMultiplier?: number
    retryOn?: (error: unknown) => boolean
  } = {}
): Promise<T> {
  const {
    maxRetries = 3,
    initialDelayMs = 100,
    maxDelayMs = 5000,
    backoffMultiplier = 2,
    retryOn = () => true,
  } = options

  let lastError: unknown
  let delay = initialDelayMs

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn()
    } catch (error) {
      lastError = error

      if (attempt === maxRetries || !retryOn(error)) {
        throw error
      }

      logger.debug({ attempt, delay, error }, "Retrying after error")
      await new Promise((resolve) => setTimeout(resolve, delay))
      delay = Math.min(delay * backoffMultiplier, maxDelayMs)
    }
  }

  throw lastError
}

export async function withTimeout<T>(
  fn: () => Promise<T>,
  timeoutMs: number,
  fallback?: () => T | Promise<T>
): Promise<T> {
  let timeoutId: NodeJS.Timeout | undefined
  
  try {
    const result = await Promise.race([
      fn(),
      new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => reject(new Error("Operation timed out")), timeoutMs)
      }),
    ])
    
    if (timeoutId) clearTimeout(timeoutId)
    return result
  } catch (error) {
    if (timeoutId) clearTimeout(timeoutId)
    
    if (fallback && error instanceof Error && error.message === "Operation timed out") {
      return fallback()
    }
    throw error
  }
}
