/**
 * Telegram updates catch-up (gap recovery)
 *
 * GramJS (2.26.x) has no working catch-up: `catchUp()` in telegram/client/updates is an empty
 * TODO and is not exposed on TelegramClient, and the library never calls updates.getDifference.
 * Any update Telegram tried to push while the socket was down (reconnect, deploy, idle
 * disconnect, Redis/bridge outage) was silently lost.
 *
 * This module keeps a per-account "committed" updates state (pts/qts/date) — persisted in Redis
 * so it survives restarts — and after every (re)connect replays everything since that state via
 * updates.getDifference through the client's normal event pipeline, so the existing NewMessage /
 * Raw handlers process recovered messages exactly like pushed ones. The CRM receiver is
 * idempotent (lock + unique externalMessageId), so replaying an already delivered message is safe.
 *
 * The committed state only advances when every event up to it was handed to the CRM: an
 * undelivered publish (Redis failure / no bridge subscriber) blocks advancement and schedules a
 * replay instead.
 */
import { Api, TelegramClient, utils } from 'telegram'
import { Raw } from 'telegram/events'
import { UpdateConnectionState } from 'telegram/network'
import { _dispatchUpdate } from 'telegram/client/updates'
import type { Redis } from 'ioredis'
import { logger } from './logger'
import { trackCatchUpRun } from './metrics'
import { withTelegramPrefix, type RedisPublishOutcome } from './redis'

interface UpdatesState {
  pts: number
  qts: number
  date: number
}

interface StoredUpdatesState extends UpdatesState {
  savedAt: number
}

export interface TelegramUpdatesCatchUp {
  /** Replays updates missed since the last committed state (no-op if nothing is pending). */
  run(reason: string): Promise<void>
  /** Periodic hook (health check): retries a pending catch-up, otherwise advances the committed state. */
  tick(): Promise<void>
  /** Marks a possible gap (e.g. the health check had to reconnect the client). */
  markGap(reason: string): void
  /** An inbound event could not be handed to the CRM; it will be replayed by the next catch-up. */
  reportUndelivered(outcome: RedisPublishOutcome, messageId?: number): void
}

function readPositiveIntEnv(name: string, fallback: number): number {
  const raw = Number.parseInt(process.env[name]?.trim() ?? '', 10)
  return Number.isFinite(raw) && raw > 0 ? raw : fallback
}

const MAX_STATE_AGE_MS = readPositiveIntEnv('TELEGRAM_CATCH_UP_MAX_STATE_AGE_MS', 24 * 60 * 60 * 1000)
const MAX_MESSAGES_PER_RUN = readPositiveIntEnv('TELEGRAM_CATCH_UP_MAX_MESSAGES_PER_RUN', 500)
const RUN_TIMEOUT_MS = readPositiveIntEnv('TELEGRAM_CATCH_UP_TIMEOUT_MS', 120_000)
const GET_STATE_TIMEOUT_MS = 15_000
const RECONNECT_DELAY_MS = 1_500
const MAX_DIFFERENCE_PAGES_PER_RUN = 50
const UNDELIVERED_LOG_INTERVAL_MS = 60_000

function toState(value: { pts: number; qts: number; date: number }): UpdatesState {
  return { pts: value.pts, qts: value.qts, date: value.date }
}

function parseStoredState(raw: string): StoredUpdatesState | null {
  try {
    const parsed = JSON.parse(raw) as Partial<StoredUpdatesState>
    const values = [parsed.pts, parsed.qts, parsed.date, parsed.savedAt]
    if (values.every((value) => typeof value === 'number' && Number.isFinite(value))) {
      return parsed as StoredUpdatesState
    }
  } catch {
    // corrupted value – treated as missing
  }
  return null
}

export async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  const handle: { timer?: NodeJS.Timeout } = {}
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        handle.timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)
        handle.timer.unref?.()
      }),
    ])
  } finally {
    if (handle.timer) clearTimeout(handle.timer)
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function attachTelegramUpdatesCatchUp(params: {
  client: TelegramClient
  channelAccountId: string
  publisher: Redis | null
  /** Must return false once this client is no longer the active client for the account. */
  isActive: () => boolean
}): TelegramUpdatesCatchUp {
  const { client, channelAccountId, publisher, isActive } = params
  const stateKey = withTelegramPrefix(`telegram:updates-state:${channelAccountId}`)

  let committed: StoredUpdatesState | null = null
  let committedLoaded = false
  // Unknown on attach: the first run either replays from the persisted state or captures a baseline.
  let needsCatchUp = true
  let undeliveredEpoch = 0
  let runGeneration = 0
  let inFlight: Promise<void> | null = null
  let rerunRequested = false
  let scheduledTimer: NodeJS.Timeout | null = null
  let pendingSnapshot: { state: UpdatesState; epoch: number } | null = null
  let lastUndeliveredLogAt = 0

  const loadCommitted = async (): Promise<StoredUpdatesState | null> => {
    if (!committedLoaded) {
      if (publisher) {
        // A Redis read failure throws: the run fails and is retried instead of overwriting the
        // persisted state with a fresh baseline (which would drop the missed updates).
        const raw = await publisher.get(stateKey)
        committed = raw ? parseStoredState(raw) : null
      }
      committedLoaded = true
    }

    if (committed && Date.now() - committed.savedAt > MAX_STATE_AGE_MS) {
      logger.warn(
        `Telegram catch-up state for ${channelAccountId} is older than ${MAX_STATE_AGE_MS}ms; capturing a new baseline`
      )
      committed = null
    }
    return committed
  }

  const commit = async (state: UpdatesState): Promise<void> => {
    const stored: StoredUpdatesState = { ...state, savedAt: Date.now() }
    committed = stored
    committedLoaded = true
    if (!publisher) return
    try {
      await publisher.setex(stateKey, Math.ceil(MAX_STATE_AGE_MS / 1000), JSON.stringify(stored))
    } catch (error) {
      logger.warn(`Failed to persist Telegram catch-up state for ${channelAccountId}:`, errorMessage(error))
    }
  }

  const fetchServerState = async (): Promise<UpdatesState> => {
    const state = await client.invoke(new Api.updates.GetState())
    return toState(state)
  }

  const markGap = (reason: string) => {
    needsCatchUp = true
    pendingSnapshot = null
    logger.debug(`Telegram catch-up gap marked for ${channelAccountId}: ${reason}`)
  }

  const replayDifference = async (
    difference: Api.updates.Difference | Api.updates.DifferenceSlice,
    isCurrent: () => boolean,
    epochAtStart: number
  ): Promise<{ status: 'ok' | 'undelivered' | 'stale'; replayed: number }> => {
    const entities = new Map<string, Api.TypeUser | Api.TypeChat>()
    for (const entity of [...difference.users, ...difference.chats]) {
      try {
        entities.set(utils.getPeerId(entity), entity)
      } catch {
        // entities without a peer id (e.g. *Empty) are not needed for dispatch
      }
    }

    let replayed = 0
    const missedUpdates = [
      ...difference.newMessages
        .filter((message) => message instanceof Api.Message || message instanceof Api.MessageService)
        .map((message) => new Api.UpdateNewMessage({ message, pts: 0, ptsCount: 0 })),
      // A message sent and edited within the gap comes once, with its last text. The CRM may already have the first one.
      ...difference.newMessages
        .filter((message) => message instanceof Api.Message && message.editDate)
        .map((message) => new Api.UpdateEditMessage({ message, pts: 0, ptsCount: 0 })),
      ...difference.otherUpdates.filter(
        (update) =>
          update instanceof Api.UpdateEditMessage ||
          update instanceof Api.UpdateReadHistoryInbox ||
          update instanceof Api.UpdateReadHistoryOutbox
      ),
    ]
    for (const update of missedUpdates) {
      if (!isCurrent()) return { status: 'stale', replayed }

      // GramJS event builders read entities from the update (see _processUpdate / NewMessageEvent).
      ;(update as unknown as { _entities?: Map<string, unknown> })._entities = entities
      try {
        await _dispatchUpdate(client, { update })
      } catch (error) {
        logger.warn(`Telegram catch-up dispatch of ${update.className} failed for ${channelAccountId}:`, errorMessage(error))
      }
      replayed++

      if (undeliveredEpoch !== epochAtStart) return { status: 'undelivered', replayed }
    }
    return { status: 'ok', replayed }
  }

  const performRun = async (reason: string): Promise<void> => {
    const generation = ++runGeneration
    const isCurrent = () => generation === runGeneration && isActive()

    if (!isActive()) return
    if (!client.connected) {
      logger.debug(`Telegram catch-up for ${channelAccountId} postponed (${reason}): client not connected`)
      return
    }

    const epochAtStart = undeliveredEpoch
    pendingSnapshot = null
    let replayedTotal = 0

    try {
      const start = await loadCommitted()
      if (!isCurrent()) return

      if (!start) {
        const baseline = await fetchServerState()
        if (!isCurrent() || undeliveredEpoch !== epochAtStart) return
        await commit(baseline)
        needsCatchUp = false
        logger.info(`Telegram updates baseline captured for ${channelAccountId} (${reason}, pts=${baseline.pts})`)
        trackCatchUpRun(true, 0)
        return
      }

      let current = toState(start)
      for (let page = 0; page < MAX_DIFFERENCE_PAGES_PER_RUN; page++) {
        const difference = await client.invoke(
          new Api.updates.GetDifference({ pts: current.pts, date: current.date, qts: current.qts })
        )
        if (!isCurrent()) return

        if (difference instanceof Api.updates.DifferenceEmpty) {
          await commit({ ...current, date: difference.date })
          if (undeliveredEpoch === epochAtStart) needsCatchUp = false
          break
        }

        if (difference instanceof Api.updates.DifferenceTooLong) {
          logger.warn(
            `Telegram catch-up gap too long for ${channelAccountId} (${reason}); skipping to the current server state`
          )
          const fresh = await fetchServerState()
          if (!isCurrent()) return
          await commit(fresh)
          needsCatchUp = false
          break
        }

        const result = await replayDifference(difference, isCurrent, epochAtStart)
        replayedTotal += result.replayed
        if (result.status !== 'ok') {
          if (result.status === 'undelivered') {
            logger.warn(
              `Telegram catch-up for ${channelAccountId} paused: events still cannot be delivered to CRM; will retry`
            )
          }
          return
        }

        const next = difference instanceof Api.updates.DifferenceSlice ? difference.intermediateState : difference.state
        current = toState(next)
        await commit(current)

        if (difference instanceof Api.updates.Difference) {
          if (undeliveredEpoch === epochAtStart) needsCatchUp = false
          break
        }

        if (replayedTotal >= MAX_MESSAGES_PER_RUN) {
          logger.info(
            `Telegram catch-up for ${channelAccountId} replayed ${replayedTotal} message(s); continuing on the next tick`
          )
          break
        }
      }

      if (replayedTotal > 0) {
        logger.info(`Telegram catch-up replayed ${replayedTotal} missed message(s) for ${channelAccountId} (${reason})`)
      }
      trackCatchUpRun(true, replayedTotal)
    } catch (error) {
      trackCatchUpRun(false, replayedTotal)
      throw error
    }
  }

  const scheduleRun = (reason: string, delayMs: number) => {
    if (scheduledTimer) return
    scheduledTimer = setTimeout(() => {
      scheduledTimer = null
      void run(reason)
    }, delayMs)
    scheduledTimer.unref?.()
  }

  const run = (reason: string): Promise<void> => {
    if (inFlight) {
      rerunRequested = true
      return inFlight
    }

    inFlight = withTimeout(performRun(reason), RUN_TIMEOUT_MS, 'Telegram catch-up')
      .catch((error: unknown) => {
        // Invalidate a timed-out run that may still be progressing in the background.
        runGeneration++
        logger.warn(`Telegram catch-up failed for ${channelAccountId} (${reason}):`, errorMessage(error))
      })
      .finally(() => {
        inFlight = null
        const rerun = rerunRequested
        rerunRequested = false
        if (rerun && needsCatchUp && isActive()) {
          scheduleRun('rerun', RECONNECT_DELAY_MS)
        }
      })
    return inFlight
  }

  const tick = async (): Promise<void> => {
    if (!isActive()) return
    if (needsCatchUp) {
      await run('tick')
      return
    }
    if (inFlight || !client.connected) return

    try {
      // Two-phase snapshot: a state fetched on the previous tick is committed only if nothing
      // went undelivered since, so slow in-flight handlers can't be skipped past.
      if (pendingSnapshot && pendingSnapshot.epoch === undeliveredEpoch && !needsCatchUp) {
        await commit(pendingSnapshot.state)
      }
      pendingSnapshot = null

      const epoch = undeliveredEpoch
      const state = await withTimeout(fetchServerState(), GET_STATE_TIMEOUT_MS, 'Telegram GetState')
      if (!needsCatchUp && epoch === undeliveredEpoch && isActive()) {
        pendingSnapshot = { state, epoch }
      }
    } catch (error) {
      logger.debug(`Telegram catch-up snapshot skipped for ${channelAccountId}: ${errorMessage(error)}`)
    }
  }

  const reportUndelivered = (outcome: RedisPublishOutcome, messageId?: number) => {
    undeliveredEpoch++
    markGap(`undelivered:${outcome}`)
    const now = Date.now()
    if (now - lastUndeliveredLogAt >= UNDELIVERED_LOG_INTERVAL_MS) {
      lastUndeliveredLogAt = now
      logger.warn(
        `Telegram event for ${channelAccountId} was not delivered to CRM (${outcome}); it will be replayed by catch-up`,
        { messageId }
      )
    }
  }

  client.addEventHandler(
    (update: UpdateConnectionState) => {
      if (!isActive()) return
      if (update.state === UpdateConnectionState.connected) {
        if (needsCatchUp) scheduleRun('reconnect', RECONNECT_DELAY_MS)
        return
      }
      // disconnected / broken: anything pushed meanwhile is lost unless we catch up
      markGap(update.state === UpdateConnectionState.broken ? 'connection-broken' : 'connection-lost')
    },
    new Raw({ types: [UpdateConnectionState] })
  )

  return { run, tick, markGap, reportUndelivered }
}
