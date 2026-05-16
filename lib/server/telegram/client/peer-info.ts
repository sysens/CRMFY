/**
 * Telegram Peer Info Resolver
 *
 * Suhbatdosh (peer) profilini Telegram service'dan oladi.
 * Asosan outbound flow uchun: birinchi marta yangi user'ga xabar yuborganda
 * uning ismi/usernamesini olishga harakat qilamiz. Brand-new user uchun
 * gramJS keshi to'lib ulgurmagani sababli darhol resolve qilolmaslik mumkin —
 * shu sababli `schedulePeerInfoResolution` qisqa kechikishlar bilan retry qiladi.
 */

import { getReadyPublisher } from '../redis/publisher'
import { createResponseWait } from '../redis/subscriber'
import { telegramChannels } from '../config/channels'
import { TIMEOUT } from '../config/constants'
import { logger } from '../../logger'

export interface TelegramPeerInfo {
  id: string
  firstName: string | null
  lastName: string | null
  username: string | null
  phone: string | null
}

interface PeerInfoResponse {
  requestId: string
  success: boolean
  user?: TelegramPeerInfo | null
  reason?: string
  error?: string
}

/**
 * Telegram service'ga `get-peer-info` so'rovi yuboradi va javobni kutadi.
 *
 * Qaytadi:
 * - `TelegramPeerInfo` — entity resolve qilindi
 * - `null` — entity hozircha mavjud emas (brand-new user yoki bot)
 * - throw — Redis xatosi yoki timeout
 */
export async function resolveTelegramPeerInfo(
  channelAccountId: string,
  userId: string
): Promise<TelegramPeerInfo | null> {
  const pub = await getReadyPublisher()
  const requestId = `peer-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`

  const responseWait = await createResponseWait(
    telegramChannels.peerInfo,
    (data) => (data as { requestId?: string }).requestId === requestId,
    TIMEOUT.PEER_INFO
  )

  try {
    await pub.publish(
      telegramChannels.getPeerInfo,
      JSON.stringify({ channelAccountId, userId, requestId })
    )
  } catch (error) {
    await responseWait.cancel()
    throw error
  }

  const result = await responseWait.result
  if (!result.ok) {
    throw result.error
  }

  const response = result.response as PeerInfoResponse
  if (!response.success) {
    logger.debug(
      { channelAccountId, userId, error: response.error },
      '[peer-info] Telegram service returned success=false'
    )
    return null
  }

  return response.user ?? null
}
