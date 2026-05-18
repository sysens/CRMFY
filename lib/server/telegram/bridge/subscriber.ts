/**
 * Telegram Message Subscriber
 * 
 * Kiruvchi xabarlar va session events uchun subscriber
 */

import type { Redis } from 'ioredis'
import { logger } from '../../logger'
import { createRedisConnection, getRedisUrl } from '../redis/connection'
import { telegramChannels } from '../config/channels'
import { handleIncomingTelegramMessage } from '../messaging/receiver'
import { handleSessionTerminated } from '../session/terminator'
import { handleReadReceipt } from '../messaging/read-receipt'
import { handleInboxRead, handleInboxUnreadSnapshot } from '../messaging/inbox-read'
import { broadcastRealtime } from '../../realtime'
import { saveTelegramUserStatus } from '../contact-status'
import type {
  IncomingTelegramMessage,
  SessionTerminatedEvent,
  UserStatusUpdate,
  ReadReceiptUpdate,
  InboxReadUpdate,
  InboxUnreadSnapshotUpdate,
} from '../types'

let messageSubscriber: Redis | null = null

/**
 * Start Message Subscriber
 * 
 * Kiruvchi xabarlar va session events uchun alohida subscriber
 */
export async function startMessageSubscriber(): Promise<void> {
  // Prevent duplicate subscribers
  if (messageSubscriber && messageSubscriber.status !== 'end') {
    logger.debug('Message subscriber already running')
    return
  }

  const url = getRedisUrl()
  if (!url) {
    logger.warn('Redis not configured, skipping message subscriber')
    return
  }

  try {
    // Create dedicated subscriber for messages
    messageSubscriber = createRedisConnection(url, {
      lazyConnect: true,
      connectionName: 'telegram-message-subscriber',
    })

    await messageSubscriber.connect()

    // Subscribe to message and session channels
    await messageSubscriber.subscribe(
      telegramChannels.message,
      telegramChannels.sessionTerminated
    )

    // Message handler
    const messageHandler = async (channel: string, message: string) => {
      try {
        if (channel === telegramChannels.sessionTerminated) {
          const data = JSON.parse(message) as SessionTerminatedEvent
          await handleSessionTerminated(data)
          return
        }

        if (channel === telegramChannels.message) {
          const receivedAt = Date.now()
          const rawData = JSON.parse(message) as Record<string, unknown>
          
          // User status update (online/offline)
          if (rawData.type === 'user_status') {
            const statusData = rawData as unknown as UserStatusUpdate
            await saveTelegramUserStatus(
              statusData.workspaceId,
              statusData.channelAccountId,
              statusData.userId,
              { isOnline: statusData.isOnline, lastSeen: statusData.lastSeen }
            )
            // Fire-and-forget, but never allow unhandled promise rejections in Node
            void broadcastRealtime(statusData.workspaceId, {
              type: 'user.status',
              payload: {
                userId: statusData.userId,
                channelAccountId: statusData.channelAccountId,
                isOnline: statusData.isOnline,
                lastSeen: statusData.lastSeen,
                sourceTs: receivedAt,
              },
            }).catch((err: unknown) => {
              logger.warn({ err }, 'Failed to broadcast user.status realtime event')
            })
            return
          }

          // Read receipt – mijoz chiquvchi xabarlarni o'qiganida
          if (rawData.type === 'read_receipt') {
            const receiptData = rawData as unknown as ReadReceiptUpdate
            await handleReadReceipt(receiptData)
            return
          }

          // Inbox read – foydalanuvchi Telegram ilovasida kiruvchi xabarlarni o'qiganda
          if (rawData.type === 'inbox_read') {
            const inboxData = rawData as unknown as InboxReadUpdate
            await handleInboxRead(inboxData)
            return
          }

          if (rawData.type === 'inbox_unread_snapshot') {
            const snapshotData: InboxUnreadSnapshotUpdate = {
              type: 'inbox_unread_snapshot',
              channelAccountId:
                typeof rawData.channelAccountId === 'string' ? rawData.channelAccountId : '',
              workspaceId: typeof rawData.workspaceId === 'string' ? rawData.workspaceId : '',
              chatId: typeof rawData.chatId === 'string' ? rawData.chatId : '',
              unreadCount: typeof rawData.unreadCount === 'number' ? rawData.unreadCount : 0,
              timestamp: typeof rawData.timestamp === 'number' ? rawData.timestamp : receivedAt,
            }
            await handleInboxUnreadSnapshot(snapshotData)
            return
          }

          // Regular incoming message
          const data: IncomingTelegramMessage = {
            ...(rawData as unknown as IncomingTelegramMessage),
            realtimeSourceTs: receivedAt,
          }
          await handleIncomingTelegramMessage(data)
          return
        }
      } catch (error) {
        logger.error({ err: error, channel }, 'Failed to process telegram message')
      }
    }

    // Remove any existing handlers before adding new one
    messageSubscriber.removeAllListeners('message')
    messageSubscriber.on('message', messageHandler)

    logger.info('Telegram message subscriber started')
  } catch (error) {
    logger.warn({ err: error }, 'Failed to start telegram message subscriber')
    messageSubscriber = null
  }
}

/**
 * Stop Message Subscriber
 */
export async function stopMessageSubscriber(): Promise<void> {
  if (messageSubscriber) {
    await messageSubscriber.quit()
    messageSubscriber = null
    logger.info('Telegram message subscriber stopped')
  }
}

/**
 * Check if message subscriber is running
 */
export function isMessageSubscriberRunning(): boolean {
  return messageSubscriber?.status === 'ready'
}
