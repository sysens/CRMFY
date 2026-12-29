import { PrismaClientKnownRequestError } from "@prisma/client/runtime/library"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { prisma } from "@/lib/server/db"
import { ensureLeadSource } from "@/lib/server/lead-sources"
import { emitEvent, recordTimelineEvent } from "@/lib/server/events"
import { captureError } from "@/lib/server/monitoring"
import { broadcastRealtime } from "@/lib/server/realtime"
import { decryptSecret } from "@/lib/server/crypto"
import { verifyMetaSignature, verifyWebhookVerifyToken } from "@/lib/server/webhook-verification"
import { logger } from "@/lib/server/logger"
import { invalidateConversationsCache } from "@/lib/server/cache/workspace-cache"
import { uploadRemoteMediaToR2 } from "@/lib/server/media-storage"
import { resolveWhatsAppCloudWebhookAccount } from "@/lib/server/whatsapp-accounts"
import { protectWebhookRequest, readWebhookBodyWithLimit } from "@/lib/server/webhook-security"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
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

const MAX_BODY_BYTES = 256 * 1024

const PERSIST_TRANSACTION_OPTIONS = { maxWait: 5_000, timeout: 10_000 } as const

/** Global env konfiguratsiyasi bilan ulangan legacy akkauntlar belgisi. */
const ENV_CONFIGURED_TOKEN_MARKER = "ENV_CONFIGURED"

function isDuplicateError(error: unknown) {
  return error instanceof PrismaClientKnownRequestError && error.code === "P2002"
}

/** `Message (workspaceId, conversationId, externalMessageId)` unique buzilishi. */
function isMessageAlreadyPersistedError(error: unknown): boolean {
  if (!isDuplicateError(error)) return false
  const meta = ((error as PrismaClientKnownRequestError).meta ?? {}) as {
    modelName?: unknown
    target?: unknown
  }
  if (meta.modelName === "Message") return true
  const target = meta.target
  if (Array.isArray(target)) return target.includes("externalMessageId")
  return typeof target === "string" && target.startsWith("Message_")
}

/**
 * Media yuklab olish uchun token: akkauntning o'z (shifrlangan) tokeni ustun,
 * legacy (`ENV_CONFIGURED`) yoki bo'sh qatorlarda global `WHATSAPP_ACCESS_TOKEN`.
 */
function resolveWhatsAppCloudAccessToken(accessTokenEncrypted: string | null | undefined): string | null {
  const envToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim() || null
  const stored = accessTokenEncrypted?.trim()
  if (!stored || stored === ENV_CONFIGURED_TOKEN_MARKER) {
    return envToken
  }
  try {
    return decryptSecret(stored) || envToken
  } catch {
    return envToken
  }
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

  if (mode === "subscribe" && challenge && verifyWebhookVerifyToken(token, verifyToken)) {
    return new Response(challenge, { status: 200 })
  }

  return NextResponse.json({ error: "Invalid token" }, { status: 403 })
}

export async function POST(req: NextRequest) {
  // phone_number_id faqat imzo tekshirilgan body ichida — rate-limit IP bo'yicha qoladi.
  const protectionResponse = await protectWebhookRequest(req, {
    provider: "whatsapp",
    maxBodyBytes: MAX_BODY_BYTES,
    maxRequests: 180,
    windowSeconds: 60,
  })
  if (protectionResponse) {
    return protectionResponse
  }

  const bodyResult = await readWebhookBodyWithLimit(req, MAX_BODY_BYTES)
  if (!bodyResult.ok) {
    return bodyResult.response
  }
  const rawBody = bodyResult.text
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

  // Qayta ishlashda xato bo'lgan xabarlar soni: > 0 bo'lsa 500 qaytaramiz,
  // shunda Meta yetkazishni qayta yuboradi (shu xabarlarning idempotency
  // qatorlari o'chirilgan; muvaffaqiyatlilari esa dedupe bo'ladi).
  let failedMessages = 0

  try {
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
        const accessToken = resolveWhatsAppCloudAccessToken(account.accessTokenEncrypted)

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
              }).catch(() => {})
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

          // 1) Kritik qism: contact + suhbat + xabar bitta tx'da. Xato bo'lsa
          //    hammasi rollback, idempotency qatori o'chiriladi va 500 qaytadi.
          let persisted: {
            conversationId: string
            savedMessage: {
              id: string
              externalMessageId: string | null
              text: string
              mediaUrl: string | null
              mediaType: string | null
              direction: Direction
              createdAt: Date
            }
          }
          try {
            const identityWhere = {
              workspaceId_provider_externalId: {
                workspaceId,
                provider: Provider.whatsapp,
                externalId: waId,
              },
            }
            const knownIdentity = await prisma.contactIdentity.findUnique({
              where: identityWhere,
              select: { contactId: true },
            })
            // ensureLeadSource o'zi P2002 ni ushlaydi — shuning uchun tx'dan tashqarida.
            const leadSourceId = knownIdentity?.contactId
              ? null
              : (await ensureLeadSource(workspaceId, "whatsapp", "WhatsApp")).id

            persisted = await prisma.$transaction(async (tx: TransactionClient) => {
              // Parallel birinchi xabarlar dublikat contact yaratmasligi uchun
              // (workspace, provider, externalId) bo'yicha lock va qayta tekshiruv.
              const identityLockKey = `${workspaceId}|${Provider.whatsapp}|${waId}`
              await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${identityLockKey}::text))`

              const identity = await tx.contactIdentity.findUnique({
                where: identityWhere,
                select: { contactId: true },
              })

              let contactId = identity?.contactId ?? null
              if (!contactId) {
                const resolvedLeadSourceId =
                  leadSourceId ?? (await ensureLeadSource(workspaceId, "whatsapp", "WhatsApp")).id
                const contact = await tx.contact.create({
                  data: {
                    workspaceId,
                    name: contactName,
                    leadSourceId: resolvedLeadSourceId,
                    phone: waId,
                  },
                  select: { id: true },
                })
                contactId = contact.id

                await tx.contactIdentity.create({
                  data: {
                    workspaceId,
                    contactId,
                    provider: Provider.whatsapp,
                    externalId: waId,
                    phone: waId,
                  },
                })
              }

              const conversation = await tx.conversation.upsert({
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
                select: { id: true },
              })

              const savedMessage = await tx.message.create({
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
                select: {
                  id: true,
                  externalMessageId: true,
                  text: true,
                  mediaUrl: true,
                  mediaType: true,
                  direction: true,
                  createdAt: true,
                },
              })

              return { conversationId: conversation.id, savedMessage }
            }, PERSIST_TRANSACTION_OPTIONS)
          } catch (err) {
            if (isMessageAlreadyPersistedError(err)) {
              // Xabar oldingi urinishda allaqachon saqlangan — qayta ishlamaymiz.
              logger.warn(
                { workspaceId, externalEventId },
                "[whatsapp webhook] message already persisted; acknowledging redelivery"
              )
              continue
            }

            failedMessages += 1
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
            continue
          }

          // 2) Ikkilamchi side-effect'lar: xabar saqlangan, shuning uchun bu
          //    yerdagi xato retry'ga olib kelmaydi (aks holda P2002 loop).
          const { conversationId, savedMessage } = persisted
          try {
            await recordWebhookLog({
              workspaceId,
              externalEventId,
              status: "processed",
              message: "Inbound WhatsApp message processed",
              metadata: {
                conversationId,
                messageId: savedMessage.id,
                chatId: waId,
                hasMedia: Boolean(mediaUrl),
              },
            })

            await recordTimelineEvent({
              workspaceId,
              entityType: TimelineEntityType.conversation,
              entityId: conversationId,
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
              entityId: conversationId,
              payload: {
                conversationId,
                messageId: savedMessage.id,
                channel: Provider.whatsapp,
              },
            })

            await broadcastRealtime(workspaceId, {
              type: "message.received",
              payload: {
                conversationId,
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
          } catch (err) {
            logger.error(
              { err, workspaceId, externalEventId, conversationId },
              "[whatsapp webhook] post-persist side effects failed"
            )
            await captureError(err, { workspaceId, externalEventId, stage: "post-process" })
          }

          invalidateConversationsCache(workspaceId).catch(() => {})
        }
      }
    }
  } catch (err) {
    logger.error({ err }, "[whatsapp webhook] processing error")
    return NextResponse.json({ ok: false }, { status: 500 })
  }

  if (failedMessages > 0) {
    return NextResponse.json({ ok: false, failedMessages }, { status: 500 })
  }

  return NextResponse.json({ ok: true })
}
