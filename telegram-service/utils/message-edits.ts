import { Api } from 'telegram'
import type { Redis } from 'ioredis'
import { formatTelegramEntitiesToMarkdown } from './format-entities'
import { safeRedisPublish, telegramChannels } from './redis'
import type { TelegramUpdatesCatchUp } from './updates-catch-up'
import { getMessageText, TELEGRAM_SERVICE_USER_ID, toTelegramTimestampMs } from './utils'

/** Passes the new text of an edited private message to the CRM, whoever edited it. */
export async function publishMessageEdit(
  publisher: Redis | null,
  account: { channelAccountId: string; workspaceId: string },
  update: Api.TypeUpdate,
  catchUp: Pick<TelegramUpdatesCatchUp, 'reportUndelivered'>
): Promise<void> {
  if (!(update instanceof Api.UpdateEditMessage)) return
  const { message } = update
  if (!(message instanceof Api.Message) || !(message.peerId instanceof Api.PeerUser)) return
  // editHide: only a reaction or similar was added, the text is the same. A live location moves this way too.
  if (message.editHide && !(message.media instanceof Api.MessageMediaGeoLive)) return

  const chatId = message.peerId.userId.toString()
  if (chatId === TELEGRAM_SERVICE_USER_ID) return

  const outcome = await safeRedisPublish(
    publisher,
    telegramChannels.message,
    JSON.stringify({
      type: 'message_edited',
      ...account,
      chatId,
      messageId: message.id,
      text: formatTelegramEntitiesToMarkdown(getMessageText(message), message.entities),
      sentAt: toTelegramTimestampMs(message.date),
    })
  )
  if (outcome !== 'delivered') catchUp.reportUndelivered(outcome, message.id)
}
