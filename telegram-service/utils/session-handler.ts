import type { Redis } from 'ioredis'
import { prisma } from '../config'
import { activeClients, healthCheckIntervals } from '../state'
import { logger } from './logger'
import { safeRedisPublish, telegramChannels } from './redis'

const terminatingClients = new Set<string>()

export interface SessionTerminatedParams {
  channelAccountId: string
  workspaceId: string
  reason: string
  publisher: Redis | null
}

export async function handleSessionTerminated(params: SessionTerminatedParams): Promise<void> {
  const { channelAccountId, workspaceId, reason, publisher } = params

  if (terminatingClients.has(channelAccountId)) {
    logger.debug(`Session termination already in progress for ${channelAccountId}`)
    return
  }

  if (!activeClients.has(channelAccountId)) {
    logger.debug(`Client ${channelAccountId} not in activeClients, skipping termination`)
    return
  }

  terminatingClients.add(channelAccountId)

  try {
    logger.warn(`Session terminated for ${channelAccountId}: ${reason}`)

    await prisma.channelAccount
      .update({
        where: { id: channelAccountId },
        data: { status: 'disconnected' },
      })
      .catch((err) => logger.error('Failed to update account status:', err))

    await prisma.telegramSession
      .update({
        where: { channelAccountId },
        data: { status: 'disconnected' },
      })
      .catch((err) => logger.error('Failed to update session status:', err))

    await safeRedisPublish(
      publisher,
      telegramChannels.sessionTerminated,
      JSON.stringify({
        channelAccountId,
        workspaceId,
        reason,
      })
    )

    const client = activeClients.get(channelAccountId)
    activeClients.delete(channelAccountId)

    const interval = healthCheckIntervals.get(channelAccountId)
    if (interval) {
      clearInterval(interval)
      healthCheckIntervals.delete(channelAccountId)
    }

    if (client) {
      try {
        await client.disconnect()
      } catch (err) {
        logger.debug(`Client disconnect error (expected): ${err}`)
      }
    }
  } finally {
    terminatingClients.delete(channelAccountId)
  }
}

export function isTerminating(channelAccountId: string): boolean {
  return terminatingClients.has(channelAccountId)
}
