import { Api } from 'telegram'
import type { Redis } from 'ioredis'
import { logger } from './logger'
import { safeRedisPublish, telegramChannels } from './redis'
import type { TelegramUpdatesCatchUp } from './updates-catch-up'

function toChatId(peer: Api.TypePeer): string | undefined {
  if (peer instanceof Api.PeerUser) return peer.userId?.toString()
  if (peer instanceof Api.PeerChat) return peer.chatId?.toString()
  if (peer instanceof Api.PeerChannel) return peer.channelId?.toString()
  return undefined
}

/**
 * Passes "read" updates to the CRM: inbox = we read the customer's messages in Telegram,
 * outbox = the customer read ours. Returns false for every other update.
 */
export async function publishReadUpdate(
  publisher: Redis | null,
  account: { channelAccountId: string; workspaceId: string },
  update: Api.TypeUpdate,
  catchUp: Pick<TelegramUpdatesCatchUp, 'reportUndelivered'>
): Promise<boolean> {
  const inbox = update instanceof Api.UpdateReadHistoryInbox ? update : null
  const read = inbox ?? (update instanceof Api.UpdateReadHistoryOutbox ? update : null)
  if (!read) return false

  const chatId = toChatId(read.peer)
  if (chatId && read.maxId != null) {
    const type = inbox ? 'inbox_read' : 'read_receipt'
    const outcome = await safeRedisPublish(
      publisher,
      telegramChannels.message,
      JSON.stringify({
        type,
        channelAccountId: account.channelAccountId,
        workspaceId: account.workspaceId,
        chatId,
        maxId: read.maxId,
        timestamp: Date.now(),
      })
    )
    if (outcome !== 'delivered') catchUp.reportUndelivered(outcome)
    logger.debug(`Read update ${type}: chatId=${chatId}, maxId=${read.maxId}`)
  }
  return true
}
