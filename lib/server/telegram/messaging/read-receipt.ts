/**
 * Read Receipt Handler
 *
 * Mijoz CRM dan yuborilgan xabarlarni Telegramda o'qiganida,
 * shu xabarlarni "read" holatiga o'tkazadi va real-time yuboradi.
 */

import { Direction, type MessageStatus } from '@prisma/client'
import { prisma } from '../../db'
import { logger } from '../../logger'
import { broadcastRealtime } from '../../realtime'
import type { ReadReceiptUpdate } from '../types'
import { buildTelegramChatIdVariants } from '../chat-id'

export async function handleReadReceipt(data: ReadReceiptUpdate): Promise<void> {
  const { channelAccountId, workspaceId, chatId, maxId } = data

  try {
    const chatIdVariants = buildTelegramChatIdVariants(chatId)
    const conversation = await prisma.conversation.findFirst({
      where: {
        workspaceId,
        channelAccountId,
        externalChatId: { in: chatIdVariants },
      },
      select: { id: true },
    })

    if (!conversation) {
      logger.debug({ chatId, workspaceId }, 'Conversation not found for read receipt')
      return
    }

    // Chiquvchi, sent holatidagi xabarlarni topamiz; externalMessageId <= maxId bo'lganlarni "read" qilamiz
    const messagesToMark = await prisma.message.findMany({
      where: {
        workspaceId,
        conversationId: conversation.id,
        direction: Direction.out,
        status: 'sent',
        externalMessageId: { not: null },
      },
      select: { id: true, externalMessageId: true },
    })

    const toUpdate = messagesToMark.filter((m) => {
      const extId = m.externalMessageId ? parseInt(m.externalMessageId, 10) : NaN
      return !Number.isNaN(extId) && extId <= maxId
    })

    if (toUpdate.length === 0) {
      return
    }

    // Schema da MessageStatus.read mavjud; prisma generate qilinmaguncha type assertion
    await prisma.message.updateMany({
      where: { id: { in: toUpdate.map((m) => m.id) } },
      data: { status: 'read' as MessageStatus },
    })

    const updatedMessages = await prisma.message.findMany({
      where: { id: { in: toUpdate.map((m) => m.id) } },
    })

    broadcastRealtime(workspaceId, {
      type: 'message.read',
      payload: {
        conversationId: conversation.id,
        messageIds: updatedMessages.map((m) => m.id),
        maxId,
      },
    })

    logger.info(
      { conversationId: conversation.id, count: updatedMessages.length, maxId },
      'Read receipt applied'
    )
  } catch (error) {
    logger.error({ err: error, data }, 'Failed to handle read receipt')
  }
}
