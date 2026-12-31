import { logger } from '../utils/logger'
import { safeRedisPublish, telegramChannels, withTelegramPrefix } from '../utils/redis'
import { activeClients } from '../state'
import { SendMessageData } from '../utils/types'
import { normalizeChatId } from '../utils/utils'
import { connectClient, resolveInputPeer } from '../utils/client-connection'
import { getOutgoingFile, getOutgoingLocation } from '../utils/outgoing-media'
import { terminateSessionOnAuthError } from '../utils/session-handler'
import { updateActivity } from '../utils/connection-manager'
import { trackMessageSent } from '../utils/metrics'
import type { Redis } from 'ioredis'
import type { TelegramClient } from 'telegram'

// The CRM waits 30 seconds for the send result.
const SEND_CONNECT_TIMEOUT_MS = 15_000

const SEND_RESULT_TTL_SECONDS = 24 * 60 * 60

// The CRM repeats a send it got no answer for, but GramJS keeps the first request through flood
// waits and reconnects of the same client, so a repeat must wait for it instead of sending again.
const inFlightSends = new Map<string, { client: TelegramClient; startedAt: number }>()

// GramJS drops a request that is queued while it reconnects: such a send never ends and would block
// every resend of the message. shortcut: a live send older than this may go out twice, use Telegram's
// random_id if that ever happens.
const SEND_STUCK_AFTER_MS = 5 * 60 * 1000

export async function handleSendMessage(publisher: Redis | null, data: SendMessageData) {
  const { channelAccountId, chatId, text, messageId, media } = data

  // ✅ Update activity
  updateActivity(channelAccountId)

  const client = activeClients.get(channelAccountId)
  const running = inFlightSends.get(messageId)
  if (running && running.client === client && Date.now() - running.startedAt < SEND_STUCK_AFTER_MS) {
    logger.info(`Message ${messageId} is still being sent, ignoring the repeated request`)
    return
  }
  const current = client && { client, startedAt: Date.now() }
  if (current) inFlightSends.set(messageId, current)

  try {
    if (!chatId || (typeof chatId !== 'string' && typeof chatId !== 'number')) {
      throw new Error(`Invalid chatId: ${chatId}`)
    }

    if (!media && (!text || typeof text !== 'string' || text.trim().length === 0)) {
      throw new Error('Message text is required for text messages')
    }

    const MAX_TELEGRAM_MESSAGE_LENGTH = 4096
    if (text && text.length > MAX_TELEGRAM_MESSAGE_LENGTH) {
      throw new Error(`Message text too long: ${text.length} characters (max ${MAX_TELEGRAM_MESSAGE_LENGTH})`)
    }

    if (!client) {
      throw new Error(`Client not found: ${channelAccountId}`)
    }

    const resultKey = withTelegramPrefix(`telegram:send-result:${messageId}`)
    const previousResult = await publisher?.get(resultKey)
    if (previousResult) {
      logger.info(`Message ${messageId} was already sent, repeating its result`)
      await safeRedisPublish(publisher, telegramChannels.sent, previousResult)
      return
    }

    if (!client.connected) {
      logger.warn(`Client ${channelAccountId} not connected, attempting reconnect...`)
      try {
        await connectClient(client, SEND_CONNECT_TIMEOUT_MS)
      } catch (error) {
        throw new Error(`Failed to connect client: ${error instanceof Error ? error.message : 'Unknown error'}`)
      }
    }

    const peer = await resolveInputPeer(client, normalizeChatId(chatId))

    // parseMode: false – GramJS would otherwise read the operator's `, ** and __ as Markdown and drop them.
    const location = media ? null : getOutgoingLocation(text)
    let result
    if (media) {
      result = await client.sendFile(peer, {
        ...(await getOutgoingFile(media.url)),
        caption: text,
        parseMode: false,
      })
    } else if (location) {
      result = await client.sendFile(peer, { file: location })
    } else {
      result = await client.sendMessage(peer, { message: text, parseMode: false })
    }

    const sentResult = JSON.stringify({
      messageId,
      success: true,
      externalMessageId: result.id,
      timestamp: Date.now(),
    })
    await publisher?.setex(resultKey, SEND_RESULT_TTL_SECONDS, sentResult).catch((err: unknown) => {
      logger.warn(`Could not store the send result of ${messageId}:`, err)
    })
    await safeRedisPublish(publisher, telegramChannels.sent, sentResult)

    // ✅ Track success metrics
    trackMessageSent(true)

    logger.info(`Message sent: ${channelAccountId} -> ${chatId} (externalId: ${result.id})`)
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error'
    logger.error(`Failed to send message ${channelAccountId} -> ${chatId}:`, errorMessage)

    await terminateSessionOnAuthError(channelAccountId, error, publisher)

    // ✅ Convert to safe error message
    const { toSafeError } = await import('../utils/error-handler')
    const safeError = toSafeError(error)

    // ✅ Track failure metrics
    trackMessageSent(false)

    await safeRedisPublish(
      publisher,
      telegramChannels.sent,
      JSON.stringify({
        messageId,
        success: false,
        error: safeError.message,
        code: safeError.code,
        // The CRM sends only from connected accounts: a missing client is still starting, so a repeat helps.
        retryable: !client || safeError.retryable,
        waitSeconds: safeError.waitSeconds,
        timestamp: Date.now(),
      })
    )
  } finally {
    if (inFlightSends.get(messageId) === current) inFlightSends.delete(messageId)
  }
}
