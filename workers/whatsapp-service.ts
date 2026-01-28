import express from "express"
import { createServer } from "http"
import cors from "cors"
import { prisma } from "../lib/server/db"
import { createWhatsAppClient, sendWhatsAppMessage, disconnectClient, getConnectedClient } from "../lib/server/whatsapp-client"
import { logger } from "../lib/server/logger"

const app = express()
const PORT = process.env.PORT || 3001
const isDev = process.env.NODE_ENV !== "production"
const WEBHOOK_BASE_URL = process.env.WEBHOOK_BASE_URL || (isDev ? "http://localhost:3000" : "")
if (!WEBHOOK_BASE_URL) {
  throw new Error("WEBHOOK_BASE_URL must be set for WhatsApp service")
}
const INTERNAL_SECRET = process.env.INTERNAL_SECRET
if (!INTERNAL_SECRET) {
  throw new Error("INTERNAL_SECRET must be set for WhatsApp service")
}

app.use(cors())
app.use(express.json())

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

    await createWhatsAppClient(
      channelAccountId,
      workspaceId,
      async (jid, name) => {
        await fetch(`${WEBHOOK_BASE_URL}/api/public/whatsapp/webhook`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Internal-Secret": INTERNAL_SECRET },
          body: JSON.stringify({
            type: "connected",
            channelAccountId,
            workspaceId,
            jid,
            name,
          }),
        }).catch((err) => logger.error({ err }, "Failed to notify connection"))
      },
      async () => {
        await fetch(`${WEBHOOK_BASE_URL}/api/public/whatsapp/webhook`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Internal-Secret": INTERNAL_SECRET },
          body: JSON.stringify({
            type: "disconnected",
            channelAccountId,
            workspaceId,
          }),
        }).catch((err) => logger.error({ err }, "Failed to notify disconnection"))
      }
    )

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
})

process.on("SIGTERM", async () => {
  logger.info("Shutting down...")
  server.close()
  await prisma.$disconnect()
  process.exit(0)
})
