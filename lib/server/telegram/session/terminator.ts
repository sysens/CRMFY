/**
 * Telegram Session Terminator
 * 
 * Session uzilganda notification yuborish
 */

import { logger } from '../../logger'
import { notifyIntegrationActivity } from '../../monitoring/activity-alerts'
import { broadcastRealtime, broadcastNotification } from '../../realtime'
import type { SessionTerminatedEvent } from '../types'

/**
 * Handle Session Terminated
 * 
 * Telegram session telefondan o'chirilganda notification yuboradi
 * 
 * @param data - Session terminated event data
 */
export async function handleSessionTerminated(
  data: SessionTerminatedEvent
): Promise<void> {
  const { channelAccountId, workspaceId, reason } = data

  logger.info(
    { channelAccountId, workspaceId, reason },
    'Telegram session terminated from device'
  )

  void notifyIntegrationActivity({
    event: 'session_expired',
    provider: 'telegram',
    channelAccountId,
    workspaceId,
    status: 'disconnected',
    reason,
  }).catch((error: unknown) => {
    logger.warn({ err: error, channelAccountId, workspaceId }, '[monitoring-bot] failed to report terminated telegram session')
  })

  // Broadcast realtime event
  broadcastRealtime(workspaceId, {
    type: 'telegram.session_terminated',
    payload: {
      channelAccountId,
      reason,
    },
  })

  // Send notification to user
  await broadcastNotification(workspaceId, {
    title: 'Telegram uzildi',
    message: "Telegram sessiyasi telefoningizdan o'chirildi. Qayta ulash uchun sozlamalarga o'ting.",
    type: 'warning',
  })
}
