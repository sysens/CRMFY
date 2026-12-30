import express from "express"
import { createServer } from "http"
import { z } from "zod"
import { prisma } from "../lib/server/db"
import {
  createWhatsAppClient,
  sendWhatsAppMessage,
  disconnectClient,
  getConnectedClient,
  getWhatsAppClientStats,
  initializeAllWhatsAppClients,
  shutdownAllWhatsAppClients,
  simulateIncomingWhatsAppWebMessage,
} from "../lib/server/whatsapp-client"
import {
  isValidInternalSecret,
  whatsAppSendRequestSchema,
} from "../lib/server/whatsapp/internal-request"
import { redis } from "../lib/server/redis"
import { disconnectRedisClient } from "../lib/server/redis/client"
import { logger } from "../lib/server/logger"

// uncaughtException / unhandledRejection handlerlari lib/server/logger.ts da ro'yxatdan o'tadi:
// fatal log + Telegram alert flush + exit(1) (rol "whatsapp" bo'lsa). Bu yerda alohida handler
// qo'shmaymiz — ular alert flush tugashidan oldin process.exit qilib qo'yadi. Rol odatda
// scripts/run-whatsapp-service.ts da o'rnatiladi; worker to'g'ridan-to'g'ri ishga tushirilsa ham
// exit xulqi saqlanishi uchun shu yerda ham default qilamiz (rol xato paytida o'qiladi).
process.env.CRMFY_PROCESS_ROLE = process.env.CRMFY_PROCESS_ROLE || "whatsapp"

const app = express()
const PORT = process.env.PORT || 3001
const INTERNAL_SECRET = process.env.INTERNAL_SECRET
if (!INTERNAL_SECRET) {
  throw new Error("INTERNAL_SECRET must be set for WhatsApp service")
}

const HEALTH_CHECK_TIMEOUT_MS = 2_000
const SHUTDOWN_TIMEOUT_MS = 15_000

// Faqat server-to-server (ichki tarmoq): CORS kerak emas — brauzerdan chaqirilmaydi.
app.disable("x-powered-by")
app.use(express.json())

const channelAccountIdSchema = z.string().trim().min(1).max(128)

const connectSchema = z.object({
  channelAccountId: channelAccountIdSchema,
  workspaceId: z.string().trim().min(1).max(128),
})

const disconnectSchema = z.object({
  channelAccountId: channelAccountIdSchema,
  logout: z.boolean().optional(),
})

const loadTestInboundSchema = z.object({
  workspaceId: z.string().min(1),
  channelAccountId: z.string().min(1),
  senderJid: z.string().min(5),
  senderName: z.string().trim().min(1).nullable().optional(),
  text: z.string().trim().min(1),
  externalMessageId: z.string().trim().min(1),
  messageAt: z.string().datetime().optional(),
  avatarUrl: z.string().url().nullable().optional(),
})

function verifyInternalRequest(req: express.Request, res: express.Response, next: express.NextFunction) {
  if (!isValidInternalSecret(req.headers["x-internal-secret"], INTERNAL_SECRET)) {
    return res.status(401).json({ error: "Unauthorized" })
  }
  next()
}

async function checkDependency(check: () => Promise<void>): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined
  try {
    await Promise.race([
      check(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("health_check_timeout")), HEALTH_CHECK_TIMEOUT_MS)
      }),
    ])
    return true
  } catch {
    return false
  } finally {
    if (timer) clearTimeout(timer)
  }
}

// Autentifikatsiyasiz, arzon: faqat agregat holat (ID/sirlar yo'q). DB yoki Redis yetib bo'lmasa — 503.
app.get("/health", async (_req, res) => {
  const [databaseOk, redisOk] = await Promise.all([
    checkDependency(async () => {
      await prisma.$queryRaw`SELECT 1`
    }),
    checkDependency(async () => {
      const reply = await redis.ping()
      if (reply !== "PONG") throw new Error("unexpected_redis_ping_reply")
    }),
  ])

  const healthy = databaseOk && redisOk
  res.status(healthy ? 200 : 503).json({
    status: healthy ? "ok" : "degraded",
    checks: {
      database: databaseOk ? "ok" : "unreachable",
      redis: redisOk ? "ok" : "unreachable",
    },
    whatsapp: getWhatsAppClientStats(),
    timestamp: new Date().toISOString(),
  })
})

app.post("/api/whatsapp/connect", verifyInternalRequest, async (req, res) => {
  const parsed = connectSchema.safeParse(req.body)
  if (!parsed.success) {
    return res.status(400).json({ error: "Missing channelAccountId or workspaceId" })
  }

  try {
    const { channelAccountId, workspaceId } = parsed.data
    const client = await createWhatsAppClient(channelAccountId, workspaceId)

    if (!client) {
      return res.status(409).json({
        error: "WhatsApp client was not started (account disconnected, owned by another instance, or service is shutting down)",
      })
    }

    res.json({ success: true, message: "WhatsApp client initialized" })
  } catch (error) {
    logger.error({ err: error }, "WhatsApp connect error")
    res.status(500).json({ error: "Failed to connect" })
  }
})

app.post("/api/whatsapp/send", verifyInternalRequest, async (req, res) => {
  const parsed = whatsAppSendRequestSchema.safeParse(req.body)
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid body", issues: parsed.error.flatten() })
  }

  try {
    const { channelAccountId, chatId, text, media } = parsed.data
    const result = await sendWhatsAppMessage(channelAccountId, chatId, text, media ?? undefined)
    res.json({ success: true, messageId: result?.key?.id })
  } catch (error) {
    logger.error({ err: error }, "WhatsApp send error")
    // 503 = xabar WhatsApp'ga umuman ketmagan, navbat xavfsiz qayta urinishi mumkin.
    const notConnected = error instanceof Error && error.message === "WhatsApp client not connected"
    res.status(notConnected ? 503 : 500).json({ error: "Failed to send message" })
  }
})

app.get("/api/whatsapp/status/:channelAccountId", verifyInternalRequest, async (req, res) => {
  try {
    const { channelAccountId } = req.params
    const client = await getConnectedClient(channelAccountId as string)

    if (client) {
      res.json({ connected: true, user: client.user })
    } else {
      res.json({ connected: false })
    }
  } catch (error) {
    logger.error({ err: error }, "WhatsApp status error")
    res.status(500).json({ error: "Failed to get status" })
  }
})

app.post("/api/whatsapp/disconnect", verifyInternalRequest, async (req, res) => {
  const parsed = disconnectSchema.safeParse(req.body)
  if (!parsed.success) {
    return res.status(400).json({ error: "Missing channelAccountId" })
  }

  try {
    await disconnectClient(parsed.data.channelAccountId, { logout: parsed.data.logout })
    res.json({ success: true })
  } catch (error) {
    logger.error({ err: error }, "WhatsApp disconnect error")
    res.status(500).json({ error: "Failed to disconnect" })
  }
})

app.get("/api/whatsapp/qr/:channelAccountId", verifyInternalRequest, async (req, res) => {
  try {
    const { channelAccountId } = req.params
    const session = await prisma.whatsAppSession.findUnique({
      where: { channelAccountId: channelAccountId as string },
      select: { qrCode: true, status: true },
    })

    if (!session) {
      return res.status(404).json({ error: "Session not found" })
    }

    res.json({ qrCode: session.qrCode, status: session.status })
  } catch (error) {
    logger.error({ err: error }, "WhatsApp QR error")
    res.status(500).json({ error: "Failed to get QR code" })
  }
})

const server = createServer(app)

server.listen(PORT, () => {
  logger.info({ port: PORT }, "WhatsApp microservice started")

  initializeAllWhatsAppClients()
    .then(() => logger.info("[whatsapp] persisted sessions initialized in microservice"))
    .catch((error) => logger.error({ err: error }, "[whatsapp] failed to initialize persisted sessions"))
})

app.post("/api/whatsapp/load-test/inbound", verifyInternalRequest, async (req, res) => {
  if (process.env.LOAD_TEST_ENABLED !== "true") {
    return res.status(404).json({ error: "Not found" })
  }

  const parsed = loadTestInboundSchema.safeParse(req.body)
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid body", issues: parsed.error.flatten() })
  }

  try {
    const payload = parsed.data
    const result = await simulateIncomingWhatsAppWebMessage({
      workspaceId: payload.workspaceId,
      channelAccountId: payload.channelAccountId,
      senderJid: payload.senderJid,
      senderName: payload.senderName ?? null,
      text: payload.text,
      externalMessageId: payload.externalMessageId,
      messageAt: payload.messageAt ? new Date(payload.messageAt) : new Date(),
      avatarUrl: payload.avatarUrl ?? null,
    })
    res.json({ success: true, ...result })
  } catch (error) {
    logger.error({ err: error }, "[whatsapp-load-test] inbound simulation failed")
    res.status(500).json({ error: "Failed to simulate inbound WhatsApp message" })
  }
})

function closeHttpServer(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!server.listening) {
      resolve()
      return
    }
    server.close((error) => (error ? reject(error) : resolve()))
    // Bo'sh keep-alive ulanishlar server.close() ni cheksiz ushlab turmasin.
    server.closeIdleConnections?.()
  })
}

let shuttingDown = false

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  if (shuttingDown) return
  shuttingDown = true
  logger.info({ signal }, "[whatsapp-service] shutting down...")

  const forceExitTimer = setTimeout(() => {
    logger.error({ signal }, "[whatsapp-service] graceful shutdown timed out; forcing exit")
    process.exit(1)
  }, SHUTDOWN_TIMEOUT_MS)
  forceExitTimer.unref()

  let exitCode = 0

  try {
    // Socketlar logout QILINMAYDI: creds va statuslar saqlanadi, keyingi boot tiklaydi.
    await shutdownAllWhatsAppClients()
  } catch (error) {
    exitCode = 1
    logger.error({ err: error }, "[whatsapp-service] failed to stop WhatsApp clients")
  }

  try {
    await closeHttpServer()
  } catch (error) {
    exitCode = 1
    logger.error({ err: error }, "[whatsapp-service] failed to close HTTP server")
  }

  try {
    await prisma.$disconnect()
  } catch (error) {
    exitCode = 1
    logger.error({ err: error }, "[whatsapp-service] failed to disconnect prisma")
  }

  await disconnectRedisClient().catch(() => {})

  clearTimeout(forceExitTimer)
  logger.info({ signal, exitCode }, "[whatsapp-service] shutdown complete")
  process.exit(exitCode)
}

process.once("SIGTERM", () => {
  void shutdown("SIGTERM")
})

process.once("SIGINT", () => {
  void shutdown("SIGINT")
})
