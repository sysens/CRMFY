import { Direction, MessageStatus, Provider, TimelineEntityType, Prisma } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { prisma } from "@/lib/server/db"
import { ensureLeadSource } from "@/lib/server/lead-sources"
import { emitEvent, recordTimelineEvent } from "@/lib/server/events"
import { captureError } from "@/lib/server/monitoring"
import { broadcastRealtime } from "@/lib/server/realtime"
import { logger } from "@/lib/server/logger"

const messageSchema = z.object({
  mid: z.string(),
  text: z.string().optional(),
  attachments: z.array(z.object({
    type: z.string(),
    payload: z.object({
      url: z.string().optional(),
    }).optional(),
  })).optional(),
  reply_to: z.object({
    mid: z.string().optional(),
  }).optional(),
})

const messagingSchema = z.object({
  sender: z.object({ id: z.string() }),
  recipient: z.object({ id: z.string() }),
  timestamp: z.number().optional(),
  message: messageSchema.optional(),
})

const entrySchema = z.object({
  id: z.string(),
  time: z.number().optional(),
  messaging: z.array(messagingSchema).optional(),
})

const webhookSchema = z.object({
  object: z.string().optional(),
  entry: z.array(entrySchema).optional(),
})

function isDuplicateError(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002"
}

async function recordWebhookLog(params: {
  workspaceId: string
  externalEventId: string
  status: string
  deduped?: boolean
  message?: string
  metadata?: Record<string, unknown>
}) {
  const log = await prisma.webhookLog.create({
    data: {
      workspaceId: params.workspaceId,
      provider: Provider.instagram,
      externalEventId: params.externalEventId,
      status: params.status,
      deduped: params.deduped ?? false,
      message: params.message,
      metadata: params.metadata as Prisma.InputJsonValue,
    },
  })

  broadcastRealtime(params.workspaceId, {
    type: "webhook.log",
    payload: {
      id: log.id,
      provider: log.provider,
      externalEventId: log.externalEventId,
      status: log.status,
      deduped: log.deduped,
      message: log.message,
      metadata: log.metadata,
      createdAt: log.createdAt,
    },
  })
}

export async function GET(req: NextRequest) {
  const url = new URL(req.url)
  const mode = url.searchParams.get("hub.mode")
  const challenge = url.searchParams.get("hub.challenge")
  const token = url.searchParams.get("hub.verify_token")
  const verifyToken = process.env.INSTAGRAM_VERIFY_TOKEN

  if (mode === "subscribe" && challenge && token && verifyToken && token === verifyToken) {
    return new Response(challenge, { status: 200 })
  }

  return NextResponse.json({ error: "Invalid token" }, { status: 403 })
}

import { verifyMetaSignature } from "@/lib/server/webhook-verification"

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text()
    const signature = req.headers.get("x-hub-signature-256") || ""
    const appSecret = process.env.FACEBOOK_APP_SECRET || process.env.INSTAGRAM_APP_SECRET

    if (appSecret && !verifyMetaSignature(rawBody, signature, appSecret)) {
      logger.warn("[instagram webhook] invalid signature")
      return NextResponse.json({ error: "Invalid signature" }, { status: 401 })
    }

    const body = JSON.parse(rawBody)
    const parsed = webhookSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ ok: true })
    }

    const webhookData = parsed.data

    if (webhookData.object !== "instagram" || !webhookData.entry?.length) {
      return NextResponse.json({ ok: true })
    }

    for (const entry of webhookData.entry) {
      const igPageId = entry.id
      const account = await prisma.channelAccount.findFirst({
        where: {
          provider: Provider.instagram,
          status: "connected",
          externalId: igPageId,
        },
      })

      if (!account) continue

      const workspaceId = account.workspaceId
      const messaging = entry.messaging ?? []

      for (const event of messaging) {
        if (!event.message) continue
        
        const senderId = event.sender.id
        if (senderId === igPageId) continue

        const externalEventId = event.message.mid
        let idempotent: { id: string } | null = null

        try {
          idempotent = await prisma.webhookIdempotency.create({
            data: {
              workspaceId,
              provider: Provider.instagram,
              externalEventId,
            },
            select: { id: true },
          })
        } catch (error) {
          if (isDuplicateError(error)) {
            await recordWebhookLog({
              workspaceId,
              externalEventId,
              status: "deduped",
              deduped: true,
              message: "Duplicate Instagram message ignored",
            })
            continue
          }
          await captureError(error, { workspaceId, externalEventId, stage: "idempotency" })
          throw error
        }

        const messageAt = event.timestamp ? new Date(event.timestamp) : new Date()
        const text = event.message.text ?? ""
        
        // Handle Media/Attachments
        const attachments = event.message.attachments ?? []
        let mediaUrl = null
        let mediaType = null
        if (attachments.length > 0) {
          mediaUrl = attachments[0].payload?.url || null
          mediaType = attachments[0].type || null
        }

        try {
          let contactIdentity = await prisma.contactIdentity.findUnique({
            where: {
              workspaceId_provider_externalId: {
                workspaceId,
                provider: Provider.instagram,
                externalId: senderId,
              },
            },
          })

            let contactId = contactIdentity?.contactId
            if (!contactId) {
              const leadSource = await ensureLeadSource(workspaceId, "instagram", "Instagram")
              const contact = await prisma.contact.create({
                data: {
                  workspaceId,
                  name: `Instagram User ${senderId.slice(-6)}`,
                  leadSourceId: leadSource.id,
                },
              })
            contactId = contact.id

            contactIdentity = await prisma.contactIdentity.create({
              data: {
                workspaceId,
                contactId,
                provider: Provider.instagram,
                externalId: senderId,
              },
            })
          }

          const conversation = await prisma.conversation.upsert({
            where: {
              workspaceId_externalChatId: {
                workspaceId,
                externalChatId: senderId,
              },
            },
            update: {
              lastMessageAt: messageAt,
              unreadCount: { increment: 1 },
              contactId,
              channelAccountId: account.id,
            },
            create: {
              workspaceId,
              channelAccountId: account.id,
              externalChatId: senderId,
              contactId,
              lastMessageAt: messageAt,
              unreadCount: 1,
            },
          })

          const savedMessage = await prisma.message.create({
            data: {
              workspaceId,
              conversationId: conversation.id,
              direction: Direction.in,
              externalMessageId: externalEventId,
              text,
              mediaUrl,
              mediaType,
              status: MessageStatus.sent,
              createdAt: messageAt,
            },
          })

          await recordWebhookLog({
            workspaceId,
            externalEventId,
            status: "processed",
            message: "Inbound Instagram DM processed",
            metadata: {
              conversationId: conversation.id,
              messageId: savedMessage.id,
              senderId,
              hasMedia: !!mediaUrl,
            },
          })

          await recordTimelineEvent({
            workspaceId,
            entityType: TimelineEntityType.conversation,
            entityId: conversation.id,
            type: "message.received.instagram",
            payload: {
              messageId: savedMessage.id,
              externalMessageId: savedMessage.externalMessageId,
              text: savedMessage.text,
              senderId,
              mediaUrl,
            },
          })

          broadcastRealtime(workspaceId, {
            type: "message.received",
            payload: {
              conversationId: conversation.id,
              messageId: savedMessage.id,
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
              channel: Provider.instagram,
            },
          })
        } catch (err) {
          await recordWebhookLog({
            workspaceId,
            externalEventId,
            status: "error",
            message: err instanceof Error ? err.message : "Unknown error",
          }).catch(() => {})

          if (idempotent?.id) {
            await prisma.webhookIdempotency.delete({ where: { id: idempotent.id } }).catch(() => {})
          }

          await captureError(err, { workspaceId, externalEventId, stage: "process" })
        }
      }
    }
  } catch (err) {
    logger.error({ err }, "[instagram webhook] global error")
  }

  return NextResponse.json({ ok: true })
}
