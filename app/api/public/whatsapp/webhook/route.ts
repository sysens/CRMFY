import { PrismaClientKnownRequestError } from "@prisma/client/runtime/library"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { prisma } from "@/lib/server/db"
import { ensureLeadSource } from "@/lib/server/lead-sources"
import { emitEvent, recordTimelineEvent } from "@/lib/server/events"
import { captureError } from "@/lib/server/monitoring"
import { broadcastRealtime } from "@/lib/server/realtime"
import { decryptSecret } from "@/lib/server/crypto"
import { verifyMetaSignature } from "@/lib/server/webhook-verification"
import { logger } from "@/lib/server/logger"
import { invalidateConversationsCache } from "@/lib/server/cache/workspace-cache"
import { uploadRemoteMediaToR2 } from "@/lib/server/media-storage"
import { resolveWhatsAppCloudWebhookAccount } from "@/lib/server/whatsapp-accounts"
import { protectWebhookRequest } from "@/lib/server/webhook-security"
import {
  Direction,
  MessageStatus,
  Provider,
  TimelineEntityType,
} from "@/lib/shared/prisma-enums"
import type { JsonObject } from "@/lib/shared/json"

const mediaSchema = z.object({
  id: z.string(),
  mime_type: z.string().optional(),
  caption: z.string().optional(),
  filename: z.string().optional(),
})

const messageSchema = z.object({
  id: z.string(),
  from: z.string(),
  timestamp: z.string().optional(),
  type: z.string(),
  text: z.object({ body: z.string() }).optional(),
  image: mediaSchema.optional(),
  video: mediaSchema.optional(),
  audio: mediaSchema.optional(),
  document: mediaSchema.optional(),
  sticker: mediaSchema.optional(),
})

const statusSchema = z.object({
  id: z.string(),
  status: z.string(),
  timestamp: z.string().optional(),
  recipient_id: z.string().optional(),
})

const changeSchema = z.object({
  value: z.object({
    metadata: z.object({ phone_number_id: z.string().optional() }).optional(),
    contacts: z
      .array(
        z.object({
          wa_id: z.string(),
          profile: z.object({ name: z.string().optional() }).optional(),
        })
      )
      .optional(),
    messages: z.array(messageSchema).optional(),
    statuses: z.array(statusSchema).optional(),
  }),
})

const webhookSchema = z.object({
  entry: z
    .array(
      z.object({
        id: z.string().optional(),
        changes: z.array(changeSchema).optional(),
      })
    )
    .optional(),
})

type MatchedOutgoingMessageRow = {
  id: string
  conversationId: string
  status: MessageStatus
}

function isDuplicateError(error: unknown) {
  return error instanceof PrismaClientKnownRequestError && error.code === "P2002"
}

async function recordWebhookLog(params: {
  workspaceId: string
  externalEventId: string
  status: string
  deduped?: boolean
  message?: string
  metadata?: JsonObject
}) {
  const log = await prisma.webhookLog.create({
    data: {
      workspaceId: params.workspaceId,
      provider: Provider.whatsapp,
      externalEventId: params.externalEventId,
      status: params.status,
      deduped: params.deduped ?? false,
      message: params.message,
      metadata: params.metadata ?? undefined,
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

async function fetchWhatsappMedia(params: {
  mediaId: string
  workspaceId: string
  channelAccountId: string
  externalMessageId: string
  fileName?: string
  mediaTypeHint?: string
  accessToken?: string | null
}): Promise<{ url: string; type: string } | null> {
  if (!params.accessToken) return null
  try {
    const metaRes = await fetch(`https://graph.facebook.com/v19.0/${params.mediaId}`, {
      headers: { Authorization: `Bearer ${params.accessToken}` },
    })
    if (!metaRes.ok) return null

    const meta = (await metaRes.json().catch(() => null)) as { url?: string; mime_type?: string } | null
    if (!meta?.url) return null

    const uploaded = await uploadRemoteMediaToR2({
      workspaceId: params.workspaceId,
      provider: "whatsapp",
      remoteUrl: meta.url,
      mediaTypeHint: meta.mime_type || params.mediaTypeHint || undefined,
      sourceId: params.externalMessageId,
      fileName: params.fileName,
      folder: "inbound",
      requestInit: {
        headers: {
          Authorization: `Bearer ${params.accessToken}`,
        },
      },
    })
    if (!uploaded) return null

    return { url: uploaded.url, type: uploaded.mediaType }
  } catch (error) {
    logger.warn(
      {
        err: error,
        mediaId: params.mediaId,
        workspaceId: params.workspaceId,
        channelAccountId: params.channelAccountId,
        externalMessageId: params.externalMessageId,
      },
      "[whatsapp] failed to fetch/upload media"
    )
    return null
  }
}

function getMessageMediaPayload(msg: z.infer<typeof messageSchema>) {
  if (msg.type === "image") return msg.image
  if (msg.type === "video") return msg.video
  if (msg.type === "audio") return msg.audio
  if (msg.type === "document") return msg.document
  if (msg.type === "sticker") return msg.sticker
  return msg.image ?? msg.video ?? msg.audio ?? msg.document ?? msg.sticker
}

function getWhatsappMessageText(msg: z.infer<typeof messageSchema>): string {
  const placeholder =
    msg.type === "video"
      ? "[Video]"
      : msg.type === "audio"
        ? "[Audio]"
        : msg.type === "document"
          ? msg.document?.filename || "[Document]"
          : msg.type === "sticker"
            ? "[Sticker]"
            : msg.type === "image"
              ? "[Image]"
              : ""

  return msg.text?.body ?? msg.image?.caption ?? msg.video?.caption ?? msg.document?.caption ?? placeholder
}

function mapWhatsAppDeliveryStatus(status: string): MessageStatus | null {
  const normalized = status.toLowerCase()
  if (normalized === "sent" || normalized === "delivered") return MessageStatus.sent
  if (normalized === "read") return MessageStatus.read
  if (normalized === "failed") return MessageStatus.failed
  return null
}

export async function GET(req: NextRequest) {
  const url = new URL(req.url)
  const mode = url.searchParams.get("hub.mode")
  const challenge = url.searchParams.get("hub.challenge")
  const token = url.searchParams.get("hub.verify_token")
  const verifyToken = process.env.WHATSAPP_VERIFY_TOKEN

  if (!verifyToken) {
    logger.error("[whatsapp webhook] WHATSAPP_VERIFY_TOKEN is not configured")
    return NextResponse.json({ error: "Webhook not configured" }, { status: 503 })
  }

  if (mode === "subscribe" && challenge && token && verifyToken && token === verifyToken) {
    return new Response(challenge, { status: 200 })
  }

  return NextResponse.json({ error: "Invalid token" }, { status: 403 })
}

export async function POST(req: NextRequest) {
  const protectionResponse = await protectWebhookRequest(req, {
    provider: "whatsapp",
    maxBodyBytes: 256 * 1024,
    maxRequests: 180,
    windowSeconds: 60,
  })
  if (protectionResponse) {
    return protectionResponse
  }

  const rawBody = await req.text()
  const signature = req.headers.get("x-hub-signature-256") || ""
  const appSecret = process.env.WHATSAPP_APP_SECRET || process.env.FACEBOOK_APP_SECRET

  if (!appSecret) {
    logger.error("[whatsapp webhook] WHATSAPP_APP_SECRET/FACEBOOK_APP_SECRET is not configured")
    return NextResponse.json({ error: "Webhook not configured" }, { status: 503 })
  }

  if (!verifyMetaSignature(rawBody, signature, appSecret)) {
    logger.warn("[whatsapp webhook] invalid signature")
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 })
  }

  let rawPayload: unknown = null
  try {
    rawPayload = JSON.parse(rawBody)
  } catch {
    return NextResponse.json({ ok: true })
  }

  const parsed = webhookSchema.safeParse(rawPayload)
  if (!parsed.success) {
    return NextResponse.json({ ok: true })
  }

  const payload = parsed.data
  if (!payload.entry?.length) {
    return NextResponse.json({ ok: true })
  }

  for (const entry of payload.entry) {
    if (!entry.changes) continue
    for (const change of entry.changes) {
      const phoneNumberId = change.value.metadata?.phone_number_id ?? null
      const account = await resolveWhatsAppCloudWebhookAccount(phoneNumberId)

      if (!account) {
        logger.warn({ phoneNumberId }, "[whatsapp webhook] no unique connected Cloud API account matched phone_number_id")
        continue
      }

      const workspaceId = account.workspaceId
      let accessToken = process.env.WHATSAPP_ACCESS_TOKEN || account.accessTokenEncrypted
      if (!process.env.WHATSAPP_ACCESS_TOKEN) {
        try {
          accessToken = decryptSecret(account.accessTokenEncrypted)
        } catch {
          accessToken = account.accessTokenEncrypted
        }
      }

      const messages = change.value.messages ?? []
      const contacts = change.value.contacts ?? []
      const statuses = change.value.statuses ?? []

      for (const statusEvent of statuses) {
        const mappedStatus = mapWhatsAppDeliveryStatus(statusEvent.status)
        if (!mappedStatus) continue

        const matchedMessages = (await prisma.message.findMany({
          where: {
            workspaceId,
            externalMessageId: statusEvent.id,
            direction: Direction.out,
          },
          select: {
            id: true,
            conversationId: true,
            status: true,
          },
        })) as MatchedOutgoingMessageRow[]
        if (matchedMessages.length === 0) continue

        await prisma.message.updateMany({
          where: {
            id: { in: matchedMessages.map((item: MatchedOutgoingMessageRow) => item.id) },
            status: { not: mappedStatus },
          },
          data: {
            status: mappedStatus,
          },
        })

        for (const message of matchedMessages as MatchedOutgoingMessageRow[]) {
          if (message.status === mappedStatus) continue
          await broadcastRealtime(workspaceId, {
            type: "message.sent",
            payload: {
              conversationId: message.conversationId,
              messageId: message.id,
              status: mappedStatus,
            },
          })
        }
      }

      for (const msg of messages) {
        const externalEventId = msg.id
        let idempotent: { id: string } | null = null
        try {
          idempotent = await prisma.webhookIdempotency.create({
            data: {
              workspaceId,
              provider: Provider.whatsapp,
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
              message: "Duplicate WhatsApp message ignored",
            })
            continue
          }
          await captureError(error, { workspaceId, externalEventId, stage: "idempotency" })
          throw error
        }

        const waId = msg.from
        const contactProfile = contacts.find((contact) => contact.wa_id === waId) ?? contacts[0]
        const contactName = contactProfile?.profile?.name || `WhatsApp ${waId}`
        const messageAt = msg.timestamp ? new Date(Number(msg.timestamp) * 1000) : new Date()

        let mediaUrl: string | null = null
        let mediaType: string | null = null

        const mediaPayload = getMessageMediaPayload(msg)
        if (mediaPayload?.id) {
          const media = await fetchWhatsappMedia({
            mediaId: mediaPayload.id,
            workspaceId,
            channelAccountId: account.id,
            externalMessageId: msg.id,
            fileName: mediaPayload.filename,
            mediaTypeHint: mediaPayload.mime_type,
            accessToken,
          })
          if (media) {
            mediaUrl = media.url
            mediaType = media.type
          }
        }

        const text = getWhatsappMessageText(msg)

        try {
          let contactIdentity = await prisma.contactIdentity.findUnique({
            where: {
              workspaceId_provider_externalId: {
                workspaceId,
                provider: Provider.whatsapp,
                externalId: waId,
              },
            },
          })

            let contactId = contactIdentity?.contactId
            if (!contactId) {
              const leadSource = await ensureLeadSource(workspaceId, "whatsapp", "WhatsApp")
              const contact = await prisma.contact.create({
                data: {
                  workspaceId,
                  name: contactName,
                  leadSourceId: leadSource.id,
                  phone: waId,
                },
              })
            contactId = contact.id

            contactIdentity = await prisma.contactIdentity.create({
              data: {
                workspaceId,
                contactId,
                provider: Provider.whatsapp,
                externalId: waId,
                phone: waId,
              },
            })
          }

          const conversation = await prisma.conversation.upsert({
            where: {
              workspaceId_channelAccountId_externalChatId: {
                workspaceId,
                channelAccountId: account.id,
                externalChatId: waId,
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
              externalChatId: waId,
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
              externalMessageId: msg.id,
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
            message: "Inbound WhatsApp message processed",
            metadata: {
              conversationId: conversation.id,
              messageId: savedMessage.id,
              chatId: waId,
              hasMedia: Boolean(mediaUrl),
            },
          })

          await recordTimelineEvent({
            workspaceId,
            entityType: TimelineEntityType.conversation,
            entityId: conversation.id,
            type: "message.received.whatsapp",
            payload: {
              messageId: savedMessage.id,
              externalMessageId: savedMessage.externalMessageId,
              text: savedMessage.text,
              mediaUrl: savedMessage.mediaUrl,
              mediaType: savedMessage.mediaType,
              chatId: waId,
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

          await broadcastRealtime(workspaceId, {
            type: "message.received",
            payload: {
              conversationId: conversation.id,
              messageId: savedMessage.id,
              message: {
                id: savedMessage.id,
                text: savedMessage.text,
                mediaType: savedMessage.mediaType,
                mediaUrl: savedMessage.mediaUrl,
                hasMedia: Boolean(savedMessage.mediaUrl),
                direction: savedMessage.direction,
                createdAt: savedMessage.createdAt,
              },
            },
          })

          invalidateConversationsCache(workspaceId).catch(() => {})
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
  }

  return NextResponse.json({ ok: true })
}
