import * as Sentry from "@sentry/nextjs"
import { logger } from "./lib/server/logger"

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    try {
      const { startTelegramBridge } = await import('./lib/server/telegram-client')
      await startTelegramBridge()
      logger.info('[telegram] Bridge started (listening to microservice)')
    } catch (error) {
      logger.warn({ err: error }, '[telegram] Bridge initialization skipped')
    }

    try {
      const { startTelegramHealthCheck } = await import('./lib/server/telegram-health-check')
      startTelegramHealthCheck()
      logger.info('[telegram] Health check started')
    } catch (error) {
      logger.warn({ err: error }, '[telegram] Health check initialization skipped')
    }

    try {
      const { initializeAllWhatsAppClients } = await import('./lib/server/whatsapp-client')
      initializeAllWhatsAppClients()
        .then(() => logger.info('[whatsapp] WhatsApp Web clients initialized via instrumentation'))
        .catch((err) => logger.error({ err }, '[whatsapp] Failed to initialize clients in instrumentation'))
    } catch (error) {
      logger.warn({ err: error }, '[whatsapp] Client initialization skipped')
    }

    try {
      const { startTelegramMediaWorker } = await import('./workers/telegram-media.worker')
      startTelegramMediaWorker()
    } catch (error) {
      logger.warn({ err: error }, '[telegram] Media worker initialization skipped')
    }
  }

  if (process.env.NEXT_RUNTIME === 'edge') {
    if (process.env.SENTRY_DSN) {
      await import('./sentry.edge.config')
    }
  }
}

export const onRequestError = process.env.SENTRY_DSN
  ? Sentry.captureRequestError
  : () => { }
