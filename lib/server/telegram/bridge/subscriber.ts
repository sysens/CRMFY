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
import { handleMessageEdited } from '../messaging/message-edited'
import { handleReadReceipt } from '../messaging/read-receipt'
import { handleInboxRead, handleInboxUnreadSnapshot } from '../messaging/inbox-read'
import { createQueue } from '../../queue'
import { broadcastRealtime } from '../../realtime'
import { saveTelegramUserStatus } from '../contact-status'
import type {
  IncomingTelegramMessage,
  MessageEditedUpdate,
  SessionTerminatedEvent,
  UserStatusUpdate,
  ReadReceiptUpdate,
  InboxReadUpdate,
  InboxUnreadSnapshotUpdate,
} from '../types'

/** Incoming messages that could not be saved; workers/worker.ts saves them again. */
export const TELEGRAM_INCOMING_RETRY_QUEUE = 'telegram-incoming-retry'
const incomingRetryQueue = createQueue<Record<string, unknown>>(TELEGRAM_INCOMING_RETRY_QUEUE)
const INCOMING_RETRY_DELAY_MS = 5_000
/** With the queue's backoff about 20 minutes, enough for a database restart. */
const INCOMING_RETRY_MAX_ATTEMPTS = 10

/** The worker is killed 10 seconds after its jobs had their time to finish. */
const STOP_WAIT_MS = 5_000

const runningHandlers = new Set<Promise<void>>()
let messageSubscriber: Redis | null = null

/**
 * Start Message Subscriber
 * 
 * Kiruvchi xabarlar va session events uchun alohida subscriber
 *
 * @returns true when the subscriber is connected and subscribed (or already running)
 */
export async function startMessageSubscriber(): Promise<boolean> {
  // Prevent duplicate subscribers
  if (messageSubscriber && messageSubscriber.status !== 'end') {
    logger.debug('Message subscriber already running')
    return true
  }

  const url = getRedisUrl()
  if (!url) {
    logger.warn('Redis not configured, skipping message subscriber')
    return false
  }

  let connection: Redis | null = null
  try {
    // Create dedicated subscriber for messages
    connection = createRedisConnection(url, {
      lazyConnect: true,
      connectionName: 'telegram-message-subscriber',
    })
    messageSubscriber = connection

    await connection.connect()

    // Subscribe to message and session channels
    await connection.subscribe(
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
              {
                isOnline: statusData.isOnline,
                lastSeen: statusData.lastSeen,
                lastSeenPeriod: statusData.lastSeenPeriod,
              }
            )
            // Fire-and-forget, but never allow unhandled promise rejections in Node
            void broadcastRealtime(statusData.workspaceId, {
              type: 'user.status',
              payload: {
                userId: statusData.userId,
                channelAccountId: statusData.channelAccountId,
                isOnline: statusData.isOnline,
                lastSeen: statusData.lastSeen,
                lastSeenPeriod: statusData.lastSeenPeriod,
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

          if (rawData.type === 'message_edited') {
            await handleMessageEdited(rawData as unknown as MessageEditedUpdate)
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
          try {
            await handleIncomingTelegramMessage(data)
          } catch (error) {
            // Redis pub/sub never delivers a message twice, so without the queue it would be lost.
            logger.error(
              { err: error, channelAccountId: data.channelAccountId, messageId: data.messageId },
              'Failed to save telegram message, queued for retry'
            )
            await incomingRetryQueue.add('save-telegram-message', { ...data }, {
              delay: INCOMING_RETRY_DELAY_MS,
              maxAttempts: INCOMING_RETRY_MAX_ATTEMPTS,
            })
          }
          return
        }
      } catch (error) {
        logger.error({ err: error, channel }, 'Failed to process telegram message')
      }
    }

    // Remove any existing handlers before adding new one
    connection.removeAllListeners('message')
    connection.on('message', (channel: string, message: string) => {
      const running: Promise<void> = messageHandler(channel, message).finally(() => runningHandlers.delete(running))
      runningHandlers.add(running)
    })

    logger.info('Telegram message subscriber started')
    return true
  } catch (error) {
    logger.warn({ err: error }, 'Failed to start telegram message subscriber')
    // Stop the failed connection's own reconnect loop; the bridge retries with a fresh one.
    connection?.disconnect()
    if (messageSubscriber === connection) {
      messageSubscriber = null
    }
    return false
  }
}

/**
 * Stop Message Subscriber
 */
export async function stopMessageSubscriber(): Promise<void> {
  if (messageSubscriber) {
    await messageSubscriber.quit()
    messageSubscriber = null
    // A message that is being saved now exists nowhere else.
    await Promise.race([
      Promise.allSettled(runningHandlers),
      new Promise((resolve) => setTimeout(resolve, STOP_WAIT_MS)),
    ])
    logger.info('Telegram message subscriber stopped')
  }
}

/**
 * Check if message subscriber is running
 */
export function isMessageSubscriberRunning(): boolean {
  return messageSubscriber?.status === 'ready'
}
