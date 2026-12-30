import { Api, TelegramClient } from 'telegram'
import { StringSession } from 'telegram/sessions'
import { API_HASH, API_ID, prisma } from '../config'
import { connectClient } from '../utils/client-connection'
import { getTelegramClientOptions } from '../utils/client-options'
import { decrypt } from '../utils/crypto'
import { isAuthError } from '../utils/error-handler'
import { logger } from '../utils/logger'
import { safeRedisPublish, telegramChannels } from '../utils/redis'
import { withTimeout } from '../utils/updates-catch-up'
import { activeClients, healthCheckIntervals } from '../state'
import { DisconnectData } from '../utils/types'
import type { Redis } from 'ioredis'

// The CRM waits 30 seconds for the answer.
const CONNECT_TIMEOUT_MS = 15_000
const LOG_OUT_TIMEOUT_MS = 10_000

/** A client for an account that is not running here: its saved session still counts as a device. */
async function clientFromSavedSession(channelAccountId: string): Promise<TelegramClient | null> {
  const saved = await prisma.telegramSession.findUnique({
    where: { channelAccountId },
    select: { sessionString: true },
  })
  const sessionString = saved?.sessionString ? decrypt(saved.sessionString) : ''
  if (!sessionString) return null
  return new TelegramClient(new StringSession(sessionString), API_ID, API_HASH, getTelegramClientOptions())
}

/** Ends the session at Telegram, which removes the CRM from the phone's device list. */
async function logOutOfTelegram(client: TelegramClient): Promise<void> {
  try {
    if (!client.connected) await connectClient(client, CONNECT_TIMEOUT_MS)
    await withTimeout(client.invoke(new Api.auth.LogOut()), LOG_OUT_TIMEOUT_MS, 'ETIMEDOUT: Telegram log out')
  } catch (error) {
    // A session Telegram has already ended needs no log out.
    if (!isAuthError(error)) throw error
  }
}

export async function handleDisconnect(publisher: Redis | null, data: DisconnectData) {
  const { channelAccountId, requestId, logOut = false } = data

  try {
    const activeClient = activeClients.get(channelAccountId)
    activeClients.delete(channelAccountId)

    const interval = healthCheckIntervals.get(channelAccountId)
    if (interval) {
      clearInterval(interval)
      healthCheckIntervals.delete(channelAccountId)
    }

    const client = activeClient ?? (logOut ? await clientFromSavedSession(channelAccountId) : null)
    if (client) {
      try {
        if (logOut) await logOutOfTelegram(client)
      } finally {
        await client.destroy().catch((error: unknown) => {
          logger.warn(`Error closing client ${channelAccountId}:`, error)
        })
      }
      logger.info(`Disconnected: ${channelAccountId}${logOut ? ' (logged out)' : ''}`)
    }

    await safeRedisPublish(
      publisher,
      telegramChannels.disconnectResponse,
      JSON.stringify({
        requestId,
        channelAccountId,
        success: true,
      })
    )
  } catch (error) {
    logger.error(`Failed to log out ${channelAccountId}:`, error)
    await safeRedisPublish(
      publisher,
      telegramChannels.disconnectResponse,
      JSON.stringify({
        requestId,
        channelAccountId,
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      })
    )
  }
}
