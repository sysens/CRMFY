/**
 * Telegram Message Sender
 * 
 * Xabar yuborish funksiyalari
 */

import { getPublisher } from '../redis/publisher'
import { waitForResponse } from '../redis/subscriber'
import { telegramChannels } from '../config/channels'
import { TIMEOUT } from '../config/constants'
import { 
  TelegramConnectionError, 
  TelegramMessageError,
  TelegramValidationError 
} from '../errors/telegram-errors'
import { chatValidator } from '../../telegram-chat-validator'
import { trackMessageSent, withMetrics } from '../../telegram-metrics'
import { prisma } from '../../db'
import { logger } from '../../logger'
import type { SendMessageResult } from '../types'

/**
 * Send Telegram Message
 * 
 * Telegram orqali xabar yuboradi
 * 
 * @param channelAccountId - Channel account ID
 * @param chatId - Chat ID
 * @param text - Message text
 * @returns Message result with ID
 * @throws {TelegramValidationError} Input validation muvaffaqiyatsiz bo'lsa
 * @throws {TelegramConnectionError} Redis configured bo'lmasa
 * @throws {TelegramMessageError} Xabar yuborish muvaffaqiyatsiz bo'lsa
 */
export async function sendTelegramMessage(
  channelAccountId: string,
  chatId: string,
  text: string
): Promise<SendMessageResult> {
  return withMetrics('send_message', async () => {
    // Validate inputs
    if (!channelAccountId || typeof channelAccountId !== 'string') {
      throw new TelegramValidationError('channelAccountId', 'Invalid or missing')
    }

    if (!chatId || (typeof chatId !== 'string' && typeof chatId !== 'number')) {
      throw new TelegramValidationError('chatId', 'Invalid or missing')
    }

    if (!text || typeof text !== 'string') {
      throw new TelegramValidationError('text', 'Invalid or missing')
    }

    // Validate chat ID before sending
    const validation = await chatValidator.validateChatId(channelAccountId, chatId)
    if (!validation.valid) {
      throw new TelegramMessageError(
        `Invalid chat ID: ${chatId}. ${validation.error || 'Chat not found'}`,
        { channelAccountId, chatId }
      )
    }

    const pub = getPublisher()
    if (!pub) {
      throw new TelegramConnectionError()
    }

    // Generate unique message ID
    const messageId = `msg-${Date.now()}-${Math.random()}`

    // Get workspace ID for metrics
    const account = await prisma.channelAccount.findUnique({
      where: { id: channelAccountId },
      select: { workspaceId: true },
    })

    // CRITICAL: Subscribe to response channel BEFORE publishing request
    // to avoid race condition where telegram-service responds before we subscribe
    const responsePromise = waitForResponse(
      telegramChannels.sent,
      (data) => data.messageId === messageId,
      TIMEOUT.MESSAGE_SEND
    )

    // Small delay to ensure subscription is active (Redis pub/sub timing)
    await new Promise(resolve => setTimeout(resolve, 100))

    // Publish send message request
    await pub.publish(
      telegramChannels.send,
      JSON.stringify({
        channelAccountId,
        chatId: String(chatId), // Normalize to string
        text,
        messageId,
      })
    )

    // Wait for response from telegram-service
    try {
      const response = await responsePromise

      if (!response.success) {
        if (account) trackMessageSent(account.workspaceId, false)
        throw new TelegramMessageError(
          response.error || 'Failed to send message',
          { channelAccountId, chatId, messageId }
        )
      }

      if (account) trackMessageSent(account.workspaceId, true)

      return {
        id: messageId,
        externalMessageId: response.externalMessageId?.toString(),
      }
    } catch (error) {
      if (account) trackMessageSent(account.workspaceId, false)

      // Timeout yoki xato bo'lsa throw qilamiz – job qayta urinadi, xabar "sent" deb noto'g'ri belgilanmaydi
      logger.warn(
        { err: error, messageId, channelAccountId, chatId },
        'Telegram-service javob bermadi yoki xabar yuborish muvaffaqiyatsiz'
      )
      throw error
    }
  })
}

/**
 * Mark Telegram chat as read (CRM tomonidan).
 *
 * Bu yerda faqat Telegram servisiga signal yuboramiz; u readHistory chaqiradi
 * va natijada UpdateReadHistoryInbox orqali mavjud `inbox_read` pipeline ishga tushadi.
 */
export async function markTelegramChatRead(
  channelAccountId: string,
  chatId: string,
  workspaceId: string
): Promise<void> {
  if (!channelAccountId || typeof channelAccountId !== 'string') {
    throw new TelegramValidationError('channelAccountId', 'Invalid or missing')
  }

  if (!chatId || (typeof chatId !== 'string' && typeof chatId !== 'number')) {
    throw new TelegramValidationError('chatId', 'Invalid or missing')
  }

  if (!workspaceId || typeof workspaceId !== 'string') {
    throw new TelegramValidationError('workspaceId', 'Invalid or missing')
  }

  const pub = getPublisher()
  if (!pub) {
    throw new TelegramConnectionError()
  }

  await pub.publish(
    telegramChannels.markRead,
    JSON.stringify({
      channelAccountId,
      chatId: String(chatId),
      workspaceId,
    })
  )
}
