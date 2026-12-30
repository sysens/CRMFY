import type { Redis } from 'ioredis'
import { Api } from 'telegram'
import { activeClients } from '../state'
import { connectClient, resolveInputPeer } from '../utils/client-connection'
import { toSafeError } from '../utils/error-handler'
import { formatTelegramEntitiesToMarkdown } from '../utils/format-entities'
import { logger } from '../utils/logger'
import { safeRedisPublish, telegramChannels } from '../utils/redis'
import { terminateSessionOnAuthError } from '../utils/session-handler'
import type { EditMessageData } from '../utils/types'
import { normalizeChatId } from '../utils/utils'

// The CRM waits 30 seconds for the result.
const EDIT_CONNECT_TIMEOUT_MS = 15_000

/** Changes the text of a message that was sent from this account. */
export async function handleEditMessage(publisher: Redis | null, data: EditMessageData) {
  const { channelAccountId, chatId, externalMessageId, text, requestId } = data
  const respond = (result: { success: boolean; error?: string; code?: string }) =>
    safeRedisPublish(publisher, telegramChannels.messageEdited, JSON.stringify({ requestId, ...result }))

  try {
    const client = activeClients.get(channelAccountId)
    if (!client) throw new Error(`Client not found: ${channelAccountId}`)
    if (!client.connected) await connectClient(client, EDIT_CONNECT_TIMEOUT_MS)

    const peer = await resolveInputPeer(client, normalizeChatId(chatId))
    const [original] = await client.getMessages(peer, { ids: [externalMessageId] })
    if (!original?.out) throw new Error('MESSAGE_ID_INVALID')
    // The CRM shows bold text as **text** and edits plain text: the customer would see the signs.
    if (formatTelegramEntitiesToMarkdown(original.message, original.entities) !== original.message) {
      throw new Error('MESSAGE_HAS_FORMATTING')
    }

    try {
      await client.invoke(new Api.messages.EditMessage({ peer, id: externalMessageId, message: text }))
    } catch (error) {
      // An earlier request that the CRM got no answer for already did it.
      if (!(error instanceof Error && error.message.includes('MESSAGE_NOT_MODIFIED'))) throw error
    }

    await respond({ success: true })
    logger.info(`Message edited: ${channelAccountId} -> ${chatId} (externalId: ${externalMessageId})`)
  } catch (error) {
    await terminateSessionOnAuthError(channelAccountId, error, publisher)
    const safeError = toSafeError(error)
    await respond({ success: false, error: safeError.message, code: safeError.code })
  }
}
