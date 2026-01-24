import {
  DisconnectReason,
  WASocket,
  proto,
  downloadMediaMessage,
  WAMessage,
} from "@whiskeysockets/baileys"
import makeWASocket from "@whiskeysockets/baileys"
import { Boom } from "@hapi/boom"
import { prisma } from "./db"
import { Direction, MessageStatus, Provider, TimelineEntityType } from "@prisma/client"
import { emitEvent, recordTimelineEvent } from "./events"
import { ensureLeadSource } from "./lead-sources"
import { broadcastToWorkspace } from "./realtime"
import { usePrismaAuthState } from "./whatsapp-auth-state"
import { logger } from "./logger"

interface WhatsAppSendResult {
  key: {
    id: string
  }
}

const activeClients = new Map<string, WASocket>()
const pendingClients = new Map<string, WASocket>()

export async function createWhatsAppClient(
  channelAccountId: string,
  workspaceId: string,
  onConnected?: (jid: string, name: string) => void,
  onDisconnected?: () => void
): Promise<WASocket> {
  const existing = activeClients.get(channelAccountId) ?? pendingClients.get(channelAccountId)
  if (existing) return existing

  const { state, saveCreds } = await usePrismaAuthState(channelAccountId)

  const sock = makeWASocket({
    auth: state,
    printQRInTerminal: false,
    browser: ["CRM WhatsApp", "Chrome", "1.0.0"],
  })

  // keep a reference while pairing/connecting so it doesn't get GC'd
  pendingClients.set(channelAccountId, sock)

  sock.ev.on("creds.update", saveCreds)

  sock.ev.on("connection.update", async (update) => {
    const { connection, lastDisconnect, qr } = update

    if (qr) {
        logger.info({ channelAccountId }, "[whatsapp] new qr code generated")
        await prisma.whatsAppSession
          .update({
            where: { channelAccountId },
            data: { qrCode: qr, status: "qr_ready" },
          })
          .catch((err) => logger.error({ err, channelAccountId }, "[whatsapp] failed to update qr in db"))

      await prisma.channelAccount
        .update({
          where: { id: channelAccountId },
          data: { status: "connecting" },
        })
        .catch(() => {})
    }

    if (connection === "connecting" && !qr) {
      await prisma.whatsAppSession
        .update({
          where: { channelAccountId },
          data: { status: "connecting" },
        })
        .catch(() => {})
    }

    if (connection === "close") {
      const statusCode = (lastDisconnect?.error as Boom)?.output?.statusCode
      const shouldReconnect =
        statusCode !== DisconnectReason.loggedOut && statusCode !== 401 && statusCode !== 428

      logger.info({
          channelAccountId,
          shouldReconnect,
          statusCode,
        }, "[whatsapp] connection closed")

      pendingClients.delete(channelAccountId)
      activeClients.delete(channelAccountId)

      if (shouldReconnect) {
        setTimeout(() => {
          reconnectWhatsApp(channelAccountId, workspaceId)
        }, 5000)
      } else {
        await prisma.whatsAppSession
          .update({
            where: { channelAccountId },
            data: { status: "disconnected", qrCode: null },
          })
          .catch(() => {})

        await prisma.channelAccount
          .update({
            where: { id: channelAccountId },
            data: { status: "disconnected" },
          })
          .catch(() => {})

        onDisconnected?.()
      }

      return
    }

    if (connection === "open") {
        logger.info({ channelAccountId }, "[whatsapp] connected")

      pendingClients.delete(channelAccountId)
      activeClients.set(channelAccountId, sock)

      const me = sock.user
      const jid = me?.id || ""
      const name = me?.name || me?.verifiedName || jid.split("@")[0]

      await prisma.whatsAppSession
        .update({
          where: { channelAccountId },
          data: {
            status: "connected",
            connectedJid: jid,
            connectedName: name,
            qrCode: null,
            lastSyncAt: new Date(),
          },
        })
        .catch(() => {})

      await prisma.channelAccount
        .update({
          where: { id: channelAccountId },
          data: { status: "connected", name: `WhatsApp (${name})` },
        })
        .catch(() => {})

      onConnected?.(jid, name)
      setupMessageHandler(sock, channelAccountId, workspaceId)
    }
  })

  return sock
}

async function reconnectWhatsApp(channelAccountId: string, workspaceId: string): Promise<void> {
  try {
    await createWhatsAppClient(channelAccountId, workspaceId)
  } catch (error) {
    logger.error({ err: error }, "[whatsapp] reconnect failed")
  }
}

interface ButtonsResponseMessage {
  buttonsResponseMessage?: {
    selectedButtonId?: string
  }
  listResponseMessage?: {
    singleSelectReply?: {
      selectedRowId?: string
    }
  }
}

function unwrapMessage(message: proto.IMessage | null | undefined): proto.IMessage | null {
  if (!message) return null

  const innerMessage = message as proto.IMessage & {
    ephemeralMessage?: { message?: proto.IMessage }
    viewOnceMessage?: { message?: proto.IMessage }
    viewOnceMessageV2?: { message?: proto.IMessage }
    viewOnceMessageV2Extension?: { message?: proto.IMessage }
    documentWithCaptionMessage?: { message?: proto.IMessage }
  }
  const inner: proto.IMessage | undefined =
    innerMessage.ephemeralMessage?.message ||
    innerMessage.viewOnceMessage?.message ||
    innerMessage.viewOnceMessageV2?.message ||
    innerMessage.viewOnceMessageV2Extension?.message ||
    innerMessage.documentWithCaptionMessage?.message

  if (inner) return unwrapMessage(inner)
  return message
}

function setupMessageHandler(sock: WASocket, channelAccountId: string, workspaceId: string): void {
  const myJid = sock.user?.id

  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify") return

    for (const msg of messages) {
      try {
        if (msg.key.fromMe) continue
        if (!msg.message) continue

        let chatId = msg.key.remoteJid
        const participantJid = msg.key.participant

        if (!chatId) continue

        if (myJid && chatId === myJid && participantJid) {
          chatId = participantJid
        }

        if (!chatId) continue
        if (chatId.endsWith("@g.us") || chatId.endsWith("@broadcast") || chatId.endsWith("@newsletter")) continue
        if (myJid && chatId === myJid) continue

        const normalized = unwrapMessage(msg.message)
        if (!normalized) continue

        const senderId = chatId.split("@")[0]

        let text = ""
        let mediaUrl: string | null = null
        let mediaType: string | null = null

        if (normalized.conversation) {
          text = normalized.conversation
        } else if (normalized.extendedTextMessage) {
          text = normalized.extendedTextMessage.text || ""
        } else if (normalized.imageMessage) {
          text = normalized.imageMessage.caption || "[Image]"
          try {
            const buffer = (await downloadMediaMessage(msg, "buffer", {})) as Buffer
            mediaUrl = `data:image/jpeg;base64,${buffer.toString("base64")}`
            mediaType = "image/jpeg"
          } catch (e) {
            logger.error({ err: e }, "[whatsapp] failed to download image")
          }
        } else if (normalized.videoMessage) {
          text = normalized.videoMessage.caption || "[Video]"
        } else if (normalized.audioMessage) {
          text = "[Audio]"
        } else if (normalized.documentMessage) {
            text = normalized.documentMessage.fileName || "[Document]"
          } else {
            const buttonsMsg = normalized as ButtonsResponseMessage
            if (buttonsMsg.buttonsResponseMessage?.selectedButtonId) {
              text = buttonsMsg.buttonsResponseMessage.selectedButtonId
            } else if (buttonsMsg.listResponseMessage?.singleSelectReply?.selectedRowId) {
              text = buttonsMsg.listResponseMessage.singleSelectReply.selectedRowId
            }
          }

        if (!text.trim() && !mediaUrl) continue

        logger.info({
            channelAccountId,
            workspaceId,
            chatId,
            senderId,
            messageId: msg.key.id,
          }, "[whatsapp] inbound message")

        let contactName = senderId
        const pushName = msg.pushName
        if (pushName) {
          contactName = pushName
        }

        const existingIdentity = await prisma.contactIdentity.findUnique({
          where: {
            workspaceId_provider_externalId: {
              workspaceId,
              provider: Provider.whatsapp,
              externalId: chatId,
            },
          },
        })

        let contactId = existingIdentity?.contactId
        if (!contactId) {
          const leadSource = await ensureLeadSource(workspaceId, "whatsapp", "WhatsApp")
          const contact = await prisma.contact.create({
            data: {
              workspaceId,
              name: contactName,
              phone: senderId,
              leadSourceId: leadSource.id,
            },
          })
          contactId = contact.id
          await prisma.contactIdentity.create({
            data: {
              workspaceId,
              contactId,
              provider: Provider.whatsapp,
              externalId: chatId,
              phone: senderId,
            },
          })
        }

        const conversation = await prisma.conversation.upsert({
          where: {
            workspaceId_externalChatId: {
              workspaceId,
              externalChatId: chatId,
            },
          },
          update: {
            lastMessageAt: new Date(Number(msg.messageTimestamp) * 1000),
            unreadCount: { increment: 1 },
            contactId,
            channelAccountId,
          },
          create: {
            workspaceId,
            channelAccountId,
            externalChatId: chatId,
            contactId,
            lastMessageAt: new Date(Number(msg.messageTimestamp) * 1000),
            unreadCount: 1,
          },
        })

        const savedMessage = await prisma.message.create({
          data: {
            workspaceId,
            conversationId: conversation.id,
            direction: Direction.in,
            externalMessageId: msg.key.id,
            text,
            mediaUrl,
            mediaType,
            status: MessageStatus.sent,
            createdAt: new Date(Number(msg.messageTimestamp) * 1000),
          },
        })

        await recordTimelineEvent({
          workspaceId,
          entityType: TimelineEntityType.conversation,
          entityId: conversation.id,
          type: "message.received.whatsapp",
          payload: {
            messageId: savedMessage.id,
            text: savedMessage.text,
            mediaUrl: savedMessage.mediaUrl,
            mediaType: savedMessage.mediaType,
            chatId,
          },
        })

        await emitEvent({
          name: "message.received",
          workspaceId,
          entityType: TimelineEntityType.conversation,
          entityId: conversation.id,
          payload: {
            conversationId: conversation.id,
            messageId: savedMessage.id,
            channel: Provider.whatsapp,
          },
        })

        broadcastToWorkspace(workspaceId, {
          type: "message.received",
          payload: {
            conversationId: conversation.id,
            messageId: savedMessage.id,
            message: {
              id: savedMessage.id,
              text: savedMessage.text,
              mediaUrl: savedMessage.mediaUrl,
              mediaType: savedMessage.mediaType,
              direction: savedMessage.direction,
              createdAt: savedMessage.createdAt,
            },
          },
        })
      } catch (error) {
          logger.error({ err: error }, "[whatsapp] error processing message")
        }
    }
  })
}

export async function getConnectedClient(channelAccountId: string): Promise<WASocket | null> {
  if (activeClients.has(channelAccountId)) {
    return activeClients.get(channelAccountId)!
  }
  return null
}

export async function waitForWhatsAppClientConnected(
  channelAccountId: string,
  timeoutMs: number = 20000
): Promise<WASocket | null> {
  const startedAt = Date.now()

  while (Date.now() - startedAt < timeoutMs) {
    const client = activeClients.get(channelAccountId)
    if (client) return client
    await new Promise((resolve) => setTimeout(resolve, 250))
  }

  return null
}

export async function sendWhatsAppMessage(
  channelAccountId: string,
  chatId: string,
  text: string
): Promise<WhatsAppSendResult | null> {
  const client = await getConnectedClient(channelAccountId)
  if (!client) {
    throw new Error("WhatsApp client not connected")
  }

  const result = await client.sendMessage(chatId, { text })
  if (!result?.key?.id) return null
  return { key: { id: result.key.id } }
}

export async function disconnectClient(channelAccountId: string): Promise<void> {
  const client = activeClients.get(channelAccountId) ?? pendingClients.get(channelAccountId)
  if (client) {
    try {
      client.ev.removeAllListeners("connection.update")
      client.ev.removeAllListeners("creds.update")
      client.end(undefined)
    } catch (e) {}
    activeClients.delete(channelAccountId)
    pendingClients.delete(channelAccountId)
  }
}

export async function initializeAllWhatsAppClients(): Promise<void> {
  const sessions = await prisma.whatsAppSession.findMany({
    where: { status: "connected" },
  })

  for (const session of sessions) {
    try {
      await createWhatsAppClient(
          session.channelAccountId,
          session.workspaceId,
          () => logger.info({ channelAccountId: session.channelAccountId }, "[whatsapp] reconnected"),
          () => logger.info({ channelAccountId: session.channelAccountId }, "[whatsapp] disconnected")
        )
      } catch (error) {
        logger.error({ err: error, channelAccountId: session.channelAccountId }, "[whatsapp] failed to initialize")
      }
  }
}

export { activeClients }
