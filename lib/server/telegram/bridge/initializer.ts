/**
 * Telegram Bridge Initializer
 *
 * Telegram bridge'ni ishga tushirish
 */

import { logger } from '../../logger'
import { ensureSubscriber, subscribeToChannels, closeSubscriber } from '../redis/subscriber'
import { getRedisUrl } from '../redis/connection'
import { telegramChannels } from '../config/channels'
import { startMessageSubscriber } from './subscriber'
import { sessionManager } from '../../telegram-session-manager'
import { cacheWarmer } from '../../telegram-cache-warmer'
import { stopMessageSubscriber } from './subscriber'

const RETRY_BASE_DELAY_MS = 1_000
const RETRY_MAX_DELAY_MS = 60_000

type BridgeGlobalState = {
  __telegramBridgeStarted?: boolean
  __telegramBridgeRetry?: {
    timer: NodeJS.Timeout | null
    attempt: number
    stopped: boolean
    starting: Promise<boolean> | null
  }
}

function getBridgeState() {
  const store = globalThis as BridgeGlobalState
  if (!store.__telegramBridgeRetry) {
    store.__telegramBridgeRetry = { timer: null, attempt: 0, stopped: false, starting: null }
  }
  return store.__telegramBridgeRetry
}

function isBridgeStarted(): boolean {
  return Boolean((globalThis as BridgeGlobalState).__telegramBridgeStarted)
}

function setBridgeStarted(started: boolean): void {
  ;(globalThis as BridgeGlobalState).__telegramBridgeStarted = started
}

function clearRetryTimer(): void {
  const state = getBridgeState()
  if (state.timer) {
    clearTimeout(state.timer)
    state.timer = null
  }
}

/**
 * Redis startup paytida mavjud bo'lmasa bridge hech qachon ishga tushmay qolardi
 * (Telegram xabarlari CRM'ga yetmasdi). Exponential backoff bilan (1s → 60s) to'xtatilmaguncha qayta urinamiz.
 */
function scheduleBridgeRetry(): void {
  const state = getBridgeState()
  if (state.stopped || state.timer || isBridgeStarted()) return

  state.attempt += 1
  const exponentialDelay = Math.min(RETRY_BASE_DELAY_MS * 2 ** Math.min(state.attempt - 1, 10), RETRY_MAX_DELAY_MS)
  const delay = Math.min(exponentialDelay + Math.floor(Math.random() * 250), RETRY_MAX_DELAY_MS)

  logger.warn({ attempt: state.attempt, delayMs: delay }, 'Telegram bridge start failed; retry scheduled')
  state.timer = setTimeout(() => {
    state.timer = null
    if (state.stopped || isBridgeStarted()) return
    void attemptBridgeStart()
  }, delay)
  state.timer.unref?.()
}

async function startBridgeOnce(): Promise<boolean> {
  try {
    // Initialize Redis subscriber
    const subscriber = await ensureSubscriber()

    if (subscriber) {
      // Subscribe to response channels
      await subscribeToChannels([
        telegramChannels.authResponse,
        telegramChannels.sent,
        telegramChannels.userInfo,
        telegramChannels.activateResponse,
      ])

      // Start message subscriber (inbound messages / session events)
      const messageSubscriberStarted = await startMessageSubscriber()
      if (!messageSubscriberStarted) {
        logger.warn('Telegram bridge not initialized: message subscriber unavailable')
        return false
      }

      // Bridge stop() was requested while we were connecting
      if (getBridgeState().stopped) {
        await stopMessageSubscriber().catch(() => {})
        await closeSubscriber().catch(() => {})
        return false
      }

      // Start session manager
      sessionManager.start()

      // Start cache warmer
      await cacheWarmer.start()

      logger.info('Telegram bridge initialized with session manager and cache warmer')
      setBridgeStarted(true)
      return true
    } else {
      logger.warn('Telegram bridge not initialized: Redis subscriber unavailable')
    }
  } catch (error) {
    logger.warn({ err: error }, 'Telegram bridge initialization failed (Redis unavailable)')
  }

  return false
}

async function attemptBridgeStart(): Promise<boolean> {
  const state = getBridgeState()
  if (isBridgeStarted()) return true
  if (state.starting) return state.starting

  state.starting = (async () => {
    const started = await startBridgeOnce()
    if (started) {
      if (state.attempt > 0) {
        logger.info({ attempts: state.attempt }, 'Telegram bridge started after retry')
      }
      state.attempt = 0
      clearRetryTimer()
    } else if (getRedisUrl()) {
      // Redis is configured but not reachable yet – keep retrying in the background.
      scheduleBridgeRetry()
    }
    return started
  })().finally(() => {
    state.starting = null
  })

  return state.starting
}

/**
 * Start Telegram Bridge
 *
 * Barcha Telegram bridge komponentlarini ishga tushiradi:
 * - Redis subscriber
 * - Message subscriber
 * - Session manager
 * - Cache warmer
 *
 * Returns false when the first attempt fails; it is then retried in the background with
 * exponential backoff (capped at 60s) until it succeeds or stopTelegramBridge() is called.
 */
export async function startTelegramBridge(): Promise<boolean> {
  if (isBridgeStarted()) {
    logger.debug('Telegram bridge already started')
    return true
  }

  const state = getBridgeState()
  state.stopped = false
  return attemptBridgeStart()
}

export async function stopTelegramBridge(): Promise<void> {
  const state = getBridgeState()
  state.stopped = true
  state.attempt = 0
  clearRetryTimer()

  if (!isBridgeStarted()) {
    return
  }

  await stopMessageSubscriber().catch(() => {})
  await closeSubscriber().catch(() => {})
  sessionManager.stop()
  cacheWarmer.stop()
  setBridgeStarted(false)
  logger.info('Telegram bridge stopped')
}
