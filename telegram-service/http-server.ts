import * as http from 'http'
import type { Redis } from 'ioredis'
import { logger } from './utils/logger'
import { activeClients, tempClients } from './state'

interface HttpServerContext {
  subscriber: Redis | null
  publisher: Redis | null
}

export function startHttpServer({ subscriber, publisher }: HttpServerContext) {
  const server = http.createServer((req: http.IncomingMessage, res: http.ServerResponse) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({
          status: 'ok',
          service: 'telegram',
          redisConnected: subscriber !== null && publisher !== null,
          activeClients: activeClients.size,
          tempClients: tempClients.size,
        })
      )
    } else if (req.url === '/stats') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({
          activeClients: activeClients.size,
          tempClients: tempClients.size,
          clients: Array.from(activeClients.keys()),
        })
      )
    } else {
      res.writeHead(404)
      res.end()
    }
  })

  const PORT = process.env.PORT || 3002
  server.listen(PORT, () => {
    logger.info(`HTTP server on port ${PORT}`)
    logger.info(`Health check: http://localhost:${PORT}/health`)
  })

  return server
}
