/**
 * Connection helpers around the parts of GramJS (2.26.x) that fail silently: `connect()` returns
 * false instead of throwing, `invoke()` on a client that never connected waits forever,
 * `isUserAuthorized()` hides every error, and access hashes live only in memory.
 */
import { Api, TelegramClient } from 'telegram'
import { activeClients } from '../state'
import { updateActivity } from './connection-manager'
import { logger } from './logger'
import { withTimeout } from './updates-catch-up'

// ETIMEDOUT in the message makes toSafeError() report a retryable network error.
const CONNECT_TIMEOUT_MS = 30_000
const SESSION_CHECK_TIMEOUT_MS = 30_000

// shortcut: only the newest 1000 dialogs are loaded, page further if an account has more live chats
const DIALOGS_LIMIT = 1000
const DIALOGS_RELOAD_INTERVAL_MS = 5 * 60 * 1000

/** Connects the client or throws; never hangs. */
export async function connectClient(client: TelegramClient, timeoutMs = CONNECT_TIMEOUT_MS): Promise<void> {
  const attempt = client.connect()
  let connected: boolean
  try {
    connected = await withTimeout(attempt, timeoutMs, 'ETIMEDOUT: Telegram connection')
  } catch (error) {
    // A discarded client must not come online later, next to its replacement.
    attempt.then(() => (client._destroyed ? client.disconnect() : undefined)).catch(() => {})
    throw error
  }
  // connect() also returns false when the client is already online.
  if (!connected && !client.connected) {
    throw new Error('ETIMEDOUT: Telegram connection failed')
  }
}

/** The connected account behind a CRM request that waits for its answer. */
export async function getConnectedClient(channelAccountId: string): Promise<TelegramClient> {
  const client = activeClients.get(channelAccountId)
  if (!client) throw new Error(`Client not found: ${channelAccountId}`)
  updateActivity(channelAccountId)
  if (!client.connected) await connectClient(client)
  return client
}

/**
 * Throws the original Telegram error, so callers can tell a dead session (isAuthError) from a
 * temporary failure.
 */
export async function assertSessionAuthorized(client: TelegramClient): Promise<void> {
  await withTimeout(
    client.invoke(new Api.updates.GetState()),
    SESSION_CHECK_TIMEOUT_MS,
    'ETIMEDOUT: Telegram session check'
  )
}

/** Connects, checks the session and returns the account's own profile. */
export async function connectAuthorizedClient(client: TelegramClient): Promise<Api.User> {
  await connectClient(client)
  await assertSessionAuthorized(client)
  const me = await withTimeout(client.getMe(), SESSION_CHECK_TIMEOUT_MS, 'ETIMEDOUT: Telegram profile request')
  if (!me) {
    throw new Error('Failed to get user info')
  }
  return me
}

const dialogLoads = new WeakMap<TelegramClient, { startedAt: number; done: Promise<unknown> }>()

function loadDialogEntities(client: TelegramClient): Promise<unknown> {
  const last = dialogLoads.get(client)
  if (last && Date.now() - last.startedAt < DIALOGS_RELOAD_INTERVAL_MS) return last.done

  // GramJS puts the users of every response into its entity cache.
  const done = client.getDialogs({ limit: DIALOGS_LIMIT }).catch((error: unknown) => {
    dialogLoads.delete(client)
    throw error
  })
  dialogLoads.set(client, { startedAt: Date.now(), done })
  return done
}

/** Fills the entity cache in the background right after start, before the first reply needs it. */
export function warmEntityCache(client: TelegramClient, channelAccountId: string): void {
  loadDialogEntities(client).catch((error: unknown) => {
    logger.warn(
      `Could not preload Telegram dialogs for ${channelAccountId}:`,
      error instanceof Error ? error.message : String(error)
    )
  })
}

/**
 * Resolves a chat id to an input peer. After a restart the access hashes of non-contacts are
 * unknown, so a miss loads the dialogs once and tries again.
 */
export async function resolveInputPeer(client: TelegramClient, chatId: string | number): Promise<Api.TypeInputPeer> {
  try {
    return await client.getInputEntity(chatId)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (!/could not find the input entity|USER_ID_INVALID|PEER_ID_INVALID/i.test(message)) throw error
    await loadDialogEntities(client)
    return client.getInputEntity(chatId)
  }
}
