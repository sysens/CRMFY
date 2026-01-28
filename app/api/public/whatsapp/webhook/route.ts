import { Direction, MessageStatus, Provider, TimelineEntityType, Prisma } from "@prisma/client"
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

const messageSchema = z.object({
  id: z.string(),
  from: z.string(),
  timestamp: z.string().optional(),
  type: z.string(),
  text: z.object({ body: z.string() }).optional(),
  image: z
    .object({
      id: z.string(),
      mime_type: z.string().optional(),
      caption: z.string().optional(),
    })
    .optional(),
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
      provider: Provider.whatsapp,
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

async function fetchWhatsappMedia(mediaId: string, accessToken?: string | null): Promise<{ url: string; type: string } | null> {
  if (!accessToken) return null
  try {
    const metaRes = await fetch(`https://graph.facebook.com/v19.0/${mediaId}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    })
    if (!metaRes.ok) return null

    const meta = (await metaRes.json().catch(() => null)) as { url?: string; mime_type?: string } | null
    if (!meta?.url) return null

    const fileRes = await fetch(meta.url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    })
    if (!fileRes.ok) return null

    const arrayBuffer = await fileRes.arrayBuffer()
    const buffer = Buffer.from(arrayBuffer)
    const mimeType = meta.mime_type || "image/jpeg"
    const base64 = buffer.toString("base64")
    const dataUrl = `data:${mimeType};base64,${base64}`

    return { url: dataUrl, type: mimeType }
  } catch (error) {
    logger.warn({ err: error }, "[whatsapp] failed to fetch media")
    return null
  }
}

export async function GET(req: NextRequest) {
  const url = new URL(req.url)
  const mode = url.searchParams.get("hub.mode")
  const challenge = url.searchParams.get("hub.challenge")
  const token = url.searchParams.get("hub.verify_token")
  const verifyToken = process.env.WHATSAPP_VERIFY_TOKEN

  if (mode === "subscribe" && challenge && token && verifyToken && token === verifyToken) {
    return new Response(challenge, { status: 200 })
  }

  return NextResponse.json({ error: "Invalid token" }, { status: 403 })
}

export async function POST(req: NextRequest) {
  const rawBody = await req.text()
  const signature = req.headers.get("x-hub-signature-256") || ""
  const appSecret = process.env.WHATSAPP_APP_SECRET || process.env.FACEBOOK_APP_SECRET

  if (appSecret && !verifyMetaSignature(rawBody, signature, appSecret)) {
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

  const account = await prisma.channelAccount.findFirst({
    where: { provider: Provider.whatsapp, status: "connected" },
  })

  if (!account) {
    return NextResponse.json({ ok: true })
  }

  const workspaceId = account.workspaceId
  let accessToken = account.accessTokenEncrypted
  try {
    accessToken = decryptSecret(account.accessTokenEncrypted)
  } catch {
    accessToken = account.accessTokenEncrypted
  }

  for (const entry of payload.entry) {
    if (!entry.changes) continue
    for (const change of entry.changes) {
      const messages = change.value.messages ?? []
      const contacts = change.value.contacts ?? []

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

        if (msg.type === "image" && msg.image?.id) {
          const media = await fetchWhatsappMedia(msg.image.id, accessToken)
          if (media) {
            mediaUrl = media.url
            mediaType = media.type
          }
        }

        const text = msg.text?.body ?? msg.image?.caption ?? ""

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
              workspaceId_externalChatId: {
                workspaceId,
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
              hasMedia: !!mediaUrl,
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