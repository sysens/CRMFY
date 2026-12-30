/**
 * Telegram Message Sender
 * 
 * Xabar yuborish funksiyalari
 */

import { randomUUID } from 'crypto'

import { getReadyPublisher } from '../redis/publisher'
import { createResponseWait } from '../redis/subscriber'
import { telegramChannels } from '../config/channels'
import { TIMEOUT } from '../config/constants'
import { 
  TelegramMessageError,
  TelegramValidationError 
} from '../errors/telegram-errors'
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
 * @param messageId - CRM message ID; telegram-service sends the same ID only once
 * @returns Message result with ID
 * @throws {TelegramValidationError} Input validation muvaffaqiyatsiz bo'lsa
 * @throws {TelegramConnectionError} Redis configured bo'lmasa
 * @throws {TelegramMessageError} Xabar yuborish muvaffaqiyatsiz bo'lsa
 */
export async function sendTelegramMessage(
  channelAccountId: string,
  chatId: string,
  text: string,
  messageId: string,
  media?: { url: string }
): Promise<SendMessageResult> {
  return withMetrics('send_message', async () => {
    // Validate inputs
    if (!channelAccountId || typeof channelAccountId !== 'string') {
      throw new TelegramValidationError('channelAccountId', 'Invalid or missing')
    }

    if (!chatId || (typeof chatId !== 'string' && typeof chatId !== 'number')) {
      throw new TelegramValidationError('chatId', 'Invalid or missing')
    }

    if (typeof text !== 'string') {
      throw new TelegramValidationError('text', 'Invalid or missing')
    }
    if (!media && text.trim().length === 0) {
      throw new TelegramValidationError('text', 'Message text is required')
    }

    // Get workspace ID for metrics; refuse to send through a (soft-)disconnected account
    const account = await prisma.channelAccount.findUnique({
      where: { id: channelAccountId },
      select: { workspaceId: true, status: true },
    })
    if (!account || account.status === 'disconnected') {
      throw new TelegramMessageError(
        'Telegram akkaunt uzilgan yoki topilmadi',
        { channelAccountId, status: account?.status ?? null },
        { retryable: false }
      )
    }

    const pub = await getReadyPublisher()

    // CRITICAL: Subscribe to response channel BEFORE publishing request
    // to avoid race condition where telegram-service responds before we subscribe
    const responseWait = await createResponseWait(
      telegramChannels.sent,
      (data) => data.messageId === messageId,
      TIMEOUT.MESSAGE_SEND
    )

    // Publish send message request
    try {
      await pub.publish(
        telegramChannels.send,
        JSON.stringify({
          channelAccountId,
          chatId: String(chatId), // Normalize to string
          text,
          messageId,
          media,
        })
      )
    } catch (error) {
      await responseWait.cancel()
      throw error
    }

    // Wait for response from telegram-service
    try {
      const responseResult = await responseWait.result
      if (!responseResult.ok) {
        throw responseResult.error
      }

      const response = responseResult.response

      if (!response.success) {
        throw new TelegramMessageError(
          response.error || 'Failed to send message',
          { channelAccountId, chatId, messageId, code: response.code },
          response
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

  const pub = await getReadyPublisher()

  await pub.publish(
    telegramChannels.markRead,
    JSON.stringify({
      channelAccountId,
      chatId: String(chatId),
      workspaceId,
    })
  )
}

/** Yuborilgan xabar matnini Telegram'ning o'zida o'zgartiradi. */
export async function editTelegramMessage(input: {
  channelAccountId: string
  chatId: string
  externalMessageId: string
  text: string
}): Promise<void> {
  const externalMessageId = Number(input.externalMessageId)
  if (!Number.isInteger(externalMessageId)) {
    throw new TelegramValidationError('externalMessageId', 'Not a Telegram message ID')
  }

  const pub = await getReadyPublisher()
  const requestId = `edit-${randomUUID()}`
  // Subscribed before the request, as in sendTelegramMessage.
  const responseWait = await createResponseWait(telegramChannels.messageEdited, (data) => data.requestId === requestId)
  try {
    await pub.publish(telegramChannels.editMessage, JSON.stringify({ ...input, externalMessageId, requestId }))
  } catch (error) {
    await responseWait.cancel()
    throw error
  }

  const result = await responseWait.result
  if (!result.ok || !result.response.success) {
    throw new TelegramMessageError(
      (result.ok && result.response.error) || "Telegram javob bermadi. Birozdan keyin qayta urinib ko'ring.",
      { channelAccountId: input.channelAccountId, externalMessageId }
    )
  }
}
