import { flushErrorAlerts } from './error-alerts'
import { logger } from './logger'

process.on('uncaughtException', (error) => {
  logger.error('Uncaught Exception:', error)
  void flushErrorAlerts().finally(() => process.exit(1))
})
