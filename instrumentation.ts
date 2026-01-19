import * as Sentry from "@sentry/nextjs"
import { logger } from "./lib/server/logger"

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    if (process.env.SENTRY_DSN) {
      await import('./sentry.server.config')
    }

    const { initializeAllClients } = await import('./lib/server/telegram-client')
    initializeAllClients()
      .then(() => logger.info('[telegram] Telegram clients initialized via instrumentation'))
      .catch((err) => logger.error({ err }, '[telegram] Failed to initialize clients in instrumentation'))
      
    const { initializeAllWhatsAppClients } = await import('./lib/server/whatsapp-client')
    initializeAllWhatsAppClients()
      .then(() => logger.info('[whatsapp] WhatsApp Web clients initialized via instrumentation'))
      .catch((err) => logger.error({ err }, '[whatsapp] Failed to initialize clients in instrumentation'))

    const { startTelegramMediaWorker } = await import('./workers/telegram-media.worker')
    startTelegramMediaWorker()

    if (process.env.NODE_ENV === 'development') {
      const { startInboundWorker } = await import('./lib/server/inbound')
      startInboundWorker()
      logger.info('[inbound] Inbound worker started via instrumentation')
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
  : () => {}
