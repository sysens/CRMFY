import * as Sentry from "@sentry/nextjs"
import { logger } from "./lib/server/logger"

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    if (process.env.E2E_TEST_MODE === '1') {
      logger.info('[instrumentation] Background integration startup skipped in E2E test mode')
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

    try {
      const { startTelegramHealthCheck } = await import('./lib/server/telegram-health-check')
      startTelegramHealthCheck()
      logger.info('[telegram] Health check started')
    } catch (error) {
      logger.warn({ err: error }, '[telegram] Health check initialization skipped')
    }

    // Telegram media worker - MTProto orqali kelgan media fayllarni avtomatik R2 ga yuklaydi
    try {
      const { startTelegramMediaWorker } = await import('./workers/telegram-media.worker')
      startTelegramMediaWorker()
      logger.info('[telegram-media] Worker started via instrumentation')
    } catch (error) {
      logger.warn({ err: error }, '[telegram-media] Worker initialization skipped')
    }

    try {
      if (!process.env.WHATSAPP_SERVICE_URL) {
        const { initializeAllWhatsAppClients } = await import('./lib/server/whatsapp-client')
        initializeAllWhatsAppClients()
          .then(() => logger.info('[whatsapp] WhatsApp Web clients initialized via instrumentation'))
          .catch((err) => logger.error({ err }, '[whatsapp] Failed to initialize clients in instrumentation'))
      } else {
        logger.info('[whatsapp] Local client initialization skipped because WHATSAPP_SERVICE_URL is configured')
      }
    } catch (error) {
      logger.warn({ err: error }, '[whatsapp] Client initialization skipped')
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
