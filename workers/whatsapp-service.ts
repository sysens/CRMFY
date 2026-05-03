import express from "express"
import { createServer } from "http"
import cors from "cors"
import { z } from "zod"
import { prisma } from "../lib/server/db"
import {
  createWhatsAppClient,
  sendWhatsAppMessage,
  disconnectClient,
  getConnectedClient,
  initializeAllWhatsAppClients,
  simulateIncomingWhatsAppWebMessage,
} from "../lib/server/whatsapp-client"
import { logger } from "../lib/server/logger"

const app = express()
const PORT = process.env.PORT || 3001
const INTERNAL_SECRET = process.env.INTERNAL_SECRET
if (!INTERNAL_SECRET) {
  throw new Error("INTERNAL_SECRET must be set for WhatsApp service")
}

app.use(cors())
app.use(express.json())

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
  const secret = req.headers["x-internal-secret"]
  if (secret !== INTERNAL_SECRET) {
    return res.status(401).json({ error: "Unauthorized" })
  }
  next()
}

app.get("/health", (_req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() })
})

app.post("/api/whatsapp/connect", verifyInternalRequest, async (req, res) => {
  try {
    const { channelAccountId, workspaceId } = req.body

    if (!channelAccountId || !workspaceId) {
      return res.status(400).json({ error: "Missing channelAccountId or workspaceId" })
    }

    await createWhatsAppClient(channelAccountId, workspaceId)

    res.json({ success: true, message: "WhatsApp client initialized" })
  } catch (error) {
    logger.error({ err: error }, "WhatsApp connect error")
    res.status(500).json({ error: "Failed to connect" })
  }
})

app.post("/api/whatsapp/send", verifyInternalRequest, async (req, res) => {
  try {
    const { channelAccountId, chatId, text } = req.body

    if (!channelAccountId || !chatId || !text) {
      return res.status(400).json({ error: "Missing required fields" })
    }

    const result = await sendWhatsAppMessage(channelAccountId, chatId, text)
    res.json({ success: true, messageId: result?.key?.id })
  } catch (error) {
    logger.error({ err: error }, "WhatsApp send error")
    res.status(500).json({ error: "Failed to send message" })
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
  try {
    const { channelAccountId } = req.body
    await disconnectClient(channelAccountId as string)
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

process.on("SIGTERM", async () => {
  logger.info("Shutting down...")
  server.close()
  await prisma.$disconnect()
  process.exit(0)
})
