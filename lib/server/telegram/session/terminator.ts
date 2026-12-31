/**
 * Telegram Session Terminator
 * 
 * Session uzilganda notification yuborish
 */

import { prisma } from '../../db'
import { logger } from '../../logger'
import { notifyIntegrationActivity } from '../../monitoring/activity-alerts'
import { createNotifications } from '../../notifications'
import { broadcastToUsers } from '../../pusher'
import { broadcastRealtime } from '../../realtime'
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
  const event = { type: 'telegram.session_terminated', payload: { channelAccountId, reason } }
  broadcastRealtime(workspaceId, event)

  // Kanal egasi va adminlar: brauzeri yopiq bo'lsa ham xabar qo'ng'iroqchada qoladi
  const channel = await prisma.channelAccount.findFirst({
    where: { id: channelAccountId, workspaceId },
    select: { userId: true, members: { select: { userId: true } } },
  })
  // Ish maydoni kanaliga hamma obuna bo'la olmaydi: akkauntdan foydalanuvchilar o'z kanalidan biladi
  if (channel) {
    const userIds = [channel.userId ?? '', ...channel.members.map((member: { userId: string }) => member.userId)]
    void broadcastToUsers(userIds, event.type, event.payload)
  }
  const recipients = await prisma.workspaceMember.findMany({
    where: { workspaceId, OR: [{ role: 'admin' }, ...(channel?.userId ? [{ userId: channel.userId }] : [])] },
    select: { userId: true },
  })
  // Hodisani har bir server nusxasi oladi — bir daqiqadagi takrorlari dedupeKey bilan yutiladi
  const bucket = Math.floor(Date.now() / 60_000)
  await createNotifications(
    recipients.map(({ userId }: { userId: string }) => ({
      workspaceId,
      userId,
      title: 'Telegram uzildi',
      body: "Telegram sessiyasi bekor bo'ldi. Qayta ulash uchun sozlamalarga o'ting.",
      type: 'warning',
      link: '/settings?tab=integrations',
      dedupeKey: `telegram_terminated:${channelAccountId}:${bucket}`,
    }))
  )
}
