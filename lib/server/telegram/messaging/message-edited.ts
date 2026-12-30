import { prisma } from '../../db'
import { applyMessageEdit } from '../../inbox/message-edit'
import { logger } from '../../logger'
import { buildTelegramChatIdVariants } from '../chat-id'
import type { MessageEditedUpdate } from '../types'

const RETRY_DELAY_MS = 3_000
const MAX_RETRIES = 3
const NEW_MESSAGE_AGE_MS = 60_000

/** Telegram ilovasida (o'zimiz yoki mijoz) tahrirlangan xabar matnini CRM'da ham yangilaydi. */
export async function handleMessageEdited(data: MessageEditedUpdate): Promise<void> {
  const { channelAccountId, workspaceId, chatId, messageId, sentAt } = data
  const findMessage = () =>
    prisma.message.findFirst({
      where: {
        workspaceId,
        externalMessageId: String(messageId),
        deletedAt: null,
        conversation: { channelAccountId, externalChatId: { in: buildTelegramChatIdVariants(chatId) } },
      },
      select: { id: true, conversationId: true, text: true },
    })

  let message = await findMessage()
  // Yangi xabar mijoz profili yuklangach saqlanadi, darhol qilingan tahrir undan oldin kelishi mumkin.
  for (let retry = 0; !message && retry < MAX_RETRIES && Date.now() - sentAt < NEW_MESSAGE_AGE_MS; retry++) {
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS))
    message = await findMessage()
  }

  const text = data.text.trim()
  if (!message || message.text === text) return

  await applyMessageEdit({ workspaceId, conversationId: message.conversationId, messageId: message.id, text })
  logger.info({ conversationId: message.conversationId, messageId: message.id }, 'Telegram message edit applied')
}
