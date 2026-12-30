import { Api } from 'telegram'
import type { TelegramClient } from 'telegram'

import { logger } from '../utils/logger'
import { safeRedisPublish, telegramChannels } from '../utils/redis'
import { activeClients } from '../state'
import { connectClient } from '../utils/client-connection'
import { publishUserStatusSnapshot } from '../utils/user-status'
import type { GetPeerInfoData } from '../utils/types'
import type { Redis } from 'ioredis'

/**
 * Get Peer Info
 *
 * Telegram user'ning profile ma'lumotini (firstName, lastName, username, phone)
 * userId orqali olishga harakat qiladi.
 *
 * Asosiy holatlar:
 * 1. gramJS kesh'ida entity bor — `client.getEntity(userId)` darhol ishlaydi
 * 2. Yangi yuborilgan xabardan keyin (entity hali ulgurmagan) — kichik retry bilan ishlaydi
 * 3. Hech qachon ko'rilmagan user (brand-new bulk outreach) — null qaytaradi
 *
 * Bu handler webhook/outbound oqimini sekinlashtirmasligi uchun
 * timeout va retry budget cheklangan.
 */
export async function handleGetPeerInfo(publisher: Redis | null, data: GetPeerInfoData): Promise<void> {
  const { channelAccountId, workspaceId, userId, requestId } = data

  if (!publisher) {
    return
  }

  const responseChannel = telegramChannels.peerInfo
  const respond = async (payload: Record<string, unknown>): Promise<void> => {
    await safeRedisPublish(publisher, responseChannel, JSON.stringify({ requestId, ...payload }))
  }

  try {
    const client = activeClients.get(channelAccountId)
    if (!client) {
      logger.debug(`[getPeerInfo] Client not active: ${channelAccountId}`)
      await respond({ success: true, user: null, reason: 'client_inactive' })
      return
    }

    if (!client.connected) {
      try {
        await connectClient(client)
      } catch (connectErr) {
        const message = connectErr instanceof Error ? connectErr.message : String(connectErr)
        logger.debug(`[getPeerInfo] Client connect failed: ${message}`)
        await respond({ success: true, user: null, reason: 'client_connect_failed' })
        return
      }
    }

    const user = await resolvePeerUser(client, userId)
    if (!user) {
      logger.debug(`[getPeerInfo] Entity unavailable for user ${userId} (${channelAccountId})`)
      await respond({ success: true, user: null, reason: 'entity_unavailable' })
      return
    }

    if (user.bot) {
      await respond({ success: true, user: null, reason: 'bot_user' })
      return
    }

    if (workspaceId) {
      await publishUserStatusSnapshot(publisher, { channelAccountId, workspaceId, userId, status: user.status })
    }

    await respond({
      success: true,
      user: {
        id: String(user.id),
        firstName: user.firstName ?? null,
        lastName: user.lastName ?? null,
        username: user.username ?? null,
        phone: user.phone ?? null,
      },
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error'
    logger.warn(`[getPeerInfo] failed for ${channelAccountId}/${userId}: ${message}`)
    await respond({ success: false, user: null, error: message })
  }
}

const PEER_RESOLVE_RETRY_DELAYS_MS = [0, 200, 500]

async function resolvePeerUser(
  client: TelegramClient,
  userId: string
): Promise<Api.User | null> {
  for (const delayMs of PEER_RESOLVE_RETRY_DELAYS_MS) {
    if (delayMs > 0) {
      await sleep(delayMs)
    }

    try {
      const entity = await client.getEntity(userId)
      if (entity && 'firstName' in entity) {
        return entity as Api.User
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      // Brand-new userlar uchun "Could not find" / "input entity" / "USER_ID_INVALID" tipidagi xato keladi.
      // Bularda qayta urinish foyda bermaydi — boshqa retry'larni o'tkazib yuboramiz.
      if (/peer id invalid|input entity|user_id_invalid|could not find/i.test(message)) {
        return null
      }
      // Vaqtinchalik xato (network/timeout) — keyingi retry'da urinamiz
    }
  }
  return null
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}
