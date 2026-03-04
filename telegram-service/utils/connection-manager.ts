import { TelegramClient } from 'telegram'
import { logger } from './logger'
import { activeClients, healthCheckIntervals } from '../state'
import { setActiveConnections, setIdleConnections } from './metrics'

const MAX_IDLE_TIME = 30 * 60 * 1000 // 30 minutes
const CLEANUP_INTERVAL = 5 * 60 * 1000 // 5 minutes
const lastActivity = new Map<string, number>()
const IDLE_DISCONNECT_ENABLED = process.env.TELEGRAM_IDLE_DISCONNECT_ENABLED === "true"

/**
 * Update last activity timestamp for a client
 */
export function updateActivity(channelAccountId: string): void {
  lastActivity.set(channelAccountId, Date.now())
}

/**
 * Disconnect idle clients to free resources
 */
async function cleanupIdleClients(): Promise<void> {
  const now = Date.now()
  const idleClients: string[] = []

  for (const [accountId, lastActive] of lastActivity.entries()) {
    if (now - lastActive > MAX_IDLE_TIME) {
      idleClients.push(accountId)
    }
  }

  if (!IDLE_DISCONNECT_ENABLED) {
    setActiveConnections(activeClients.size)
    setIdleConnections(idleClients.length)
    return
  }

  for (const accountId of idleClients) {
    logger.info(`Disconnecting idle client: ${accountId}`)
    
    const client = activeClients.get(accountId)
    if (client) {
      try {
        await client.disconnect()
      } catch (error) {
        logger.warn(`Error disconnecting idle client ${accountId}:`, error)
      }
      activeClients.delete(accountId)
    }

    const interval = healthCheckIntervals.get(accountId)
    if (interval) {
      clearInterval(interval)
      healthCheckIntervals.delete(accountId)
    }

    lastActivity.delete(accountId)
  }

  if (idleClients.length > 0) {
    logger.info(`Cleaned up ${idleClients.length} idle clients`)
  }

  // Update metrics after cleanup
  const idleCount = idleClients.length
  const activeCount = activeClients.size
  
  setActiveConnections(activeCount)
  setIdleConnections(idleCount)
  
  logger.debug(`Connection metrics updated - Active: ${activeCount}, Idle: ${idleCount}`)
}

/**
 * Start connection manager
 */
export function startConnectionManager(): void {
  setInterval(cleanupIdleClients, CLEANUP_INTERVAL)
  logger.info('Connection manager started')
}

/**
 * Get connection stats
 */
export function getConnectionStats() {
  const stats = {
    activeClients: activeClients.size,
    healthChecks: healthCheckIntervals.size,
    trackedActivity: lastActivity.size,
  }
  
  // Update metrics when stats are requested
  setActiveConnections(stats.activeClients)
  
  return stats
}
