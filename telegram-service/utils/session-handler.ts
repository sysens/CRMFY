import type { Redis } from 'ioredis'
import { prisma } from '../config'
import { activeClients, healthCheckIntervals } from '../state'
import { isAuthError } from './error-handler'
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

    if (!client) {
      logger.debug(`Client ${channelAccountId} not in activeClients, DB status still updated`)
    }

    const interval = healthCheckIntervals.get(channelAccountId)
    if (interval) {
      clearInterval(interval)
      healthCheckIntervals.delete(channelAccountId)
    }

    if (client) {
      try {
        await client.destroy()
      } catch (err) {
        logger.debug(`Client disconnect error (expected): ${err}`)
      }
    }
  } finally {
    terminatingClients.delete(channelAccountId)
  }
}

export function resolveTerminationReason(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)

  if (/AUTH_KEY_DUPLICATED/i.test(message)) {
    return 'auth_key_duplicated'
  }
  if (/AUTH_KEY_UNREGISTERED/i.test(message)) {
    return 'auth_key_unregistered'
  }
  if (/SESSION_REVOKED/i.test(message)) {
    return 'session_revoked'
  }
  if (/Session not authorized/i.test(message)) {
    return 'session_not_authorized'
  }

  return 'auth_error'
}

/** For requests that know only the account: ends and announces the session if the error says it is dead. */
export async function terminateSessionOnAuthError(
  channelAccountId: string,
  error: unknown,
  publisher: Redis | null
): Promise<void> {
  if (!isAuthError(error)) return

  const account = await prisma.channelAccount
    .findUnique({ where: { id: channelAccountId }, select: { workspaceId: true } })
    .catch(() => null)
  if (!account) return

  await handleSessionTerminated({
    channelAccountId,
    workspaceId: account.workspaceId,
    reason: resolveTerminationReason(error),
    publisher,
  })
}

export function isTerminating(channelAccountId: string): boolean {
  return terminatingClients.has(channelAccountId)
}
