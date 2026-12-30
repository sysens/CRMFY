import * as Sentry from "@sentry/nextjs"
import { logger } from "./lib/server/logger"

function shouldStartTelegramBridgeInWebProcess(): boolean {
  if (process.env.E2E_TEST_MODE === "1") {
    return false
  }

  const explicitOverride = process.env.CRMFY_ENABLE_TELEGRAM_BRIDGE
  if (explicitOverride === "1" || explicitOverride === "true") {
    return true
  }

  if (explicitOverride === "0" || explicitOverride === "false") {
    return false
  }

  return process.env.NODE_ENV !== "production"
}

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    await import('./sentry.server.config')

    // Formalar API'ning zod xabarlarini foydalanuvchiga ko'rsatadi: standart inglizcha o'rniga o'zbekcha bo'lsin
    const { z } = await import('zod')
    const { zodUzbekError } = await import('./lib/shared/zod-locale')
    z.config({ localeError: zodUzbekError })

    if (!shouldStartTelegramBridgeInWebProcess()) {
      logger.info("[instrumentation] Telegram bridge startup skipped in web process")
      return
    }

    try {
      const { startTelegramBridge } = await import('./lib/server/telegram-client')
      const bridgeStarted = await startTelegramBridge()
      if (bridgeStarted) {
        logger.info('[telegram] Bridge started (listening to microservice)')
      } else {
        logger.warn('[telegram] Bridge not started')
      }
    } catch (error) {
      logger.warn({ err: error }, '[telegram] Bridge initialization skipped')
    }
  }

  if (process.env.NEXT_RUNTIME === 'edge') {
    if (process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN) {
      await import('./sentry.edge.config')
    }
  }
}

export const onRequestError = process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN
  ? Sentry.captureRequestError
  : () => { }
