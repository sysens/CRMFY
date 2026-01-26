import { TelegramClient } from 'telegram'
import { logger } from './logger'
import { activeClients, healthCheckIntervals } from '../state'
import { setActiveConnections, setIdleConnections } from '../../lib/server/telegram-metrics'

const MAX_IDLE_TIME = 30 * 60 * 1000 // 30 minutes
const CLEANUP_INTERVAL = 5 * 60 * 1000 // 5 minutes
const lastActivity = new Map<string, number>()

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
  const toDisconnect: string[] = []

  for (const [accountId, lastActive] of lastActivity.entries()) {
    if (now - lastActive > MAX_IDLE_TIME) {
      toDisconnect.push(accountId)
    }
  }

  for (const accountId of toDisconnect) {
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

  if (toDisconnect.length > 0) {
    logger.info(`Cleaned up ${toDisconnect.length} idle clients`)
  }

  // Update metrics after cleanup
  const idleCount = toDisconnect.length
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
