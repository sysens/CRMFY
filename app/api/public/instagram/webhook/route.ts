import { PrismaClientKnownRequestError } from "@prisma/client/runtime/client"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { prisma } from "@/lib/server/db"
import { ensureLeadSource } from "@/lib/server/lead-sources"
import { startConversationSla } from "@/lib/server/inbox/conversation-sla"
import { restoreContactOnInbound } from "@/lib/server/services/contact/contact.repository"
import { ensureLeadForConversation } from "@/lib/server/services/inbox-lead-bridge"
import { emitEvent, recordTimelineEvent } from "@/lib/server/events"
import { captureError } from "@/lib/server/monitoring"
import { broadcastRealtime } from "@/lib/server/realtime"
import { logger } from "@/lib/server/logger"
import { decryptSecret } from "@/lib/server/crypto"
import { uploadRemoteMediaToR2 } from "@/lib/server/media-storage"
import { resolveConnectedAccountResolution } from "@/lib/server/channel-account-resolution"
import { protectWebhookRequest, readWebhookBodyWithLimit } from "@/lib/server/webhook-security"
import { verifyMetaSignature, verifyWebhookVerifyToken } from "@/lib/server/webhook-verification"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import {
  Direction,
  MessageStatus,
  Provider,
  TimelineEntityType,
} from "@/lib/shared/prisma-enums"
import type { JsonObject } from "@/lib/shared/json"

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

// Bitta notanish element butun yetkazishni (qolgan xabarlarni ham) yo'qotmasin.
const entrySchema = z.object({
  id: z.string(),
  time: z.number().optional(),
  messaging: z.array(messagingSchema.nullable().catch(null)).optional(),
})

const webhookSchema = z.object({
  object: z.string().optional(),
  entry: z.array(entrySchema.nullable().catch(null)).optional(),
})

const MAX_BODY_BYTES = 192 * 1024

const PERSIST_TRANSACTION_OPTIONS = { maxWait: 5_000, timeout: 10_000 } as const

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

function inferMimeTypeFromAttachmentType(type: string | undefined): string | undefined {
  if (!type) return undefined
  const normalized = type.toLowerCase()
  if (normalized === "image") return "image/jpeg"
  if (normalized === "video") return "video/mp4"
  if (normalized === "audio") return "audio/ogg"
  if (normalized === "file") return "application/octet-stream"
  if (normalized.includes("/")) return normalized
  return undefined
}

function placeholderFromAttachmentType(type: string | undefined): string {
  const normalized = (type || "").toLowerCase()
  if (normalized === "image") return "[Image]"
  if (normalized === "video") return "[Video]"
  if (normalized === "audio") return "[Audio]"
  if (normalized === "sticker") return "[Sticker]"
  if (normalized === "file") return "[File]"
  return "[Media]"
}

async function ensureInstagramContactIdentity(params: {
  workspaceId: string
  senderId: string
  ownerId: string | null
}): Promise<{ contactId: string }> {
  const existingIdentity = await prisma.contactIdentity.findUnique({
    where: {
      workspaceId_provider_externalId: {
        workspaceId: params.workspaceId,
        provider: Provider.instagram,
        externalId: params.senderId,
      },
    },
    select: { contactId: true },
  })

  if (existingIdentity?.contactId) {
    return {
      contactId: await restoreContactOnInbound({
        workspaceId: params.workspaceId,
        contactId: existingIdentity.contactId,
        provider: Provider.instagram,
      }),
    }
  }

  const leadSource = await ensureLeadSource(params.workspaceId, "instagram", "Instagram")

  try {
    return await prisma.$transaction(async (tx: TransactionClient) => {
      // Parallel birinchi xabarlar dublikat contact yaratmasligi uchun
      // (workspace, provider, externalId) bo'yicha tx-darajasidagi lock.
      const identityLockKey = `${params.workspaceId}|${Provider.instagram}|${params.senderId}`
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${identityLockKey}::text))`

      const identityInTransaction = await tx.contactIdentity.findUnique({
        where: {
          workspaceId_provider_externalId: {
            workspaceId: params.workspaceId,
            provider: Provider.instagram,
            externalId: params.senderId,
          },
        },
        select: { contactId: true },
      })

      if (identityInTransaction?.contactId) {
        return { contactId: identityInTransaction.contactId }
      }

      // Name'ni hardcode qilmaymiz — Zernio sync yoki keyingi ma'lumot kelganda
      // identity username/profile API'dan to'g'ri qiymat backfill bo'ladi.
      const contact = await tx.contact.create({
        data: {
          workspaceId: params.workspaceId,
          ownerId: params.ownerId ?? undefined,
          name: null,
          leadSourceId: leadSource.id,
        },
        select: { id: true },
      })

      const identity = await tx.contactIdentity.create({
        data: {
          workspaceId: params.workspaceId,
          contactId: contact.id,
          provider: Provider.instagram,
          externalId: params.senderId,
        },
        select: { contactId: true },
      })

      return { contactId: identity.contactId }
    })
  } catch (error) {
    if (!isDuplicateError(error)) {
      throw error
    }

    const concurrentIdentity = await prisma.contactIdentity.findUnique({
      where: {
        workspaceId_provider_externalId: {
          workspaceId: params.workspaceId,
          provider: Provider.instagram,
          externalId: params.senderId,
        },
      },
      select: { contactId: true },
    })

    if (!concurrentIdentity?.contactId) {
      throw error
    }

    return { contactId: concurrentIdentity.contactId }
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
      provider: Provider.instagram,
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

export async function GET(req: NextRequest) {
  const url = new URL(req.url)
  const mode = url.searchParams.get("hub.mode")
  const challenge = url.searchParams.get("hub.challenge")
  const token = url.searchParams.get("hub.verify_token")
  const verifyToken = process.env.INSTAGRAM_VERIFY_TOKEN

  if (!verifyToken) {
    logger.error("[instagram webhook] INSTAGRAM_VERIFY_TOKEN is not configured")
    return NextResponse.json({ error: "Webhook not configured" }, { status: 503 })
  }

  if (mode === "subscribe" && challenge && verifyWebhookVerifyToken(token, verifyToken)) {
    return new Response(challenge, { status: 200 })
  }

  return NextResponse.json({ error: "Invalid token" }, { status: 403 })
}

export async function POST(req: NextRequest) {
  // Qayta ishlashda xato bo'lgan xabarlar soni: > 0 bo'lsa 500 qaytaramiz,
  // shunda Meta yetkazishni qayta yuboradi (idempotency qatori o'chirilgan).
  let failedMessages = 0

  try {
    // IG account id faqat imzo tekshirilgan body ichida — rate-limit IP bo'yicha qoladi.
    const protectionResponse = await protectWebhookRequest(req, {
      provider: "instagram",
      maxBodyBytes: MAX_BODY_BYTES,
      maxRequests: 120,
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
    // Instagram Facebook ilovasi orqali ham, o'zining alohida ilovasi orqali ham ulanishi mumkin.
    const appSecrets = [process.env.FACEBOOK_APP_SECRET, process.env.INSTAGRAM_APP_SECRET].filter(
      (secret): secret is string => Boolean(secret)
    )

    if (appSecrets.length === 0) {
      logger.error("[instagram webhook] FACEBOOK_APP_SECRET/INSTAGRAM_APP_SECRET is not configured")
      return NextResponse.json({ error: "Webhook not configured" }, { status: 503 })
    }

    if (!appSecrets.some((secret) => verifyMetaSignature(rawBody, signature, secret))) {
      logger.warn("[instagram webhook] invalid signature")
      return NextResponse.json({ error: "Invalid signature" }, { status: 401 })
    }

    let body: unknown
    try {
      body = JSON.parse(rawBody)
    } catch {
      // Imzo to'g'ri, lekin JSON buzuq — qayta yuborish yordam bermaydi.
      logger.warn("[instagram webhook] invalid JSON payload ignored")
      return NextResponse.json({ ok: true })
    }
    const parsed = webhookSchema.safeParse(body)
    if (!parsed.success) {
      logger.warn("[instagram webhook] payload in an unknown format ignored")
      return NextResponse.json({ ok: true })
    }

    const webhookData = parsed.data

    if (webhookData.object !== "instagram" || !webhookData.entry?.length) {
      return NextResponse.json({ ok: true })
    }

    for (const entry of webhookData.entry) {
      if (!entry) {
        logger.warn("[instagram webhook] entry in an unknown format skipped")
        continue
      }
      const igPageId = entry.id
      const resolution = await resolveConnectedAccountResolution({
        provider: Provider.instagram,
        externalIds: [igPageId],
      })
      const account = resolution.account

      if (!account) {
        const count = await prisma.channelAccount.count({
          where: {
            provider: Provider.instagram,
            status: { in: ["connected", "active"] },
            externalId: igPageId,
          },
        })
        logger.warn(
          {
            igPageId,
            count,
            matchedWorkspaces: resolution.workspaceCount,
          },
          "[instagram webhook] no resolvable connected channel account for id"
        )
        continue
      }

      if (resolution.duplicateInWorkspace) {
        logger.warn(
          {
            igPageId,
            workspaceId: account.workspaceId,
            duplicateCount: resolution.matchCount,
          },
          "[instagram webhook] duplicate active channel accounts detected; using newest match"
        )
      }

      const workspaceId = account.workspaceId
      let accessToken: string | null = null
      try {
        accessToken = account.accessTokenEncrypted ? decryptSecret(account.accessTokenEncrypted) : null
      } catch {
        accessToken = account.accessTokenEncrypted ?? null
      }
      const messaging = entry.messaging ?? []

      for (const event of messaging) {
        if (!event) {
          logger.warn({ workspaceId }, "[instagram webhook] message in an unknown format skipped")
          continue
        }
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
            }).catch(() => {})
            continue
          }
          await captureError(error, { workspaceId, externalEventId, stage: "idempotency" })
          throw error
        }

        const messageAt = event.timestamp ? new Date(event.timestamp) : new Date()

        // Handle Media/Attachments
        const attachments = event.message.attachments ?? []
        let mediaUrl = null
        let mediaType = null
        const firstAttachment = attachments.find((attachment) => {
          const rawUrl = attachment.payload?.url
          return typeof rawUrl === "string" && rawUrl.trim().length > 0
        })
        if (firstAttachment?.payload?.url) {
          const uploaded = await uploadRemoteMediaToR2({
            workspaceId,
            provider: "instagram",
            remoteUrl: firstAttachment.payload.url,
            mediaTypeHint: inferMimeTypeFromAttachmentType(firstAttachment.type),
            sourceId: externalEventId,
            folder: "inbound",
            requestInit: accessToken
              ? {
                  headers: {
                    Authorization: `Bearer ${accessToken}`,
                  },
                }
              : undefined,
          })
          if (uploaded) {
            mediaUrl = uploaded.url
            mediaType = uploaded.mediaType
          } else {
            mediaType = inferMimeTypeFromAttachmentType(firstAttachment.type) || firstAttachment.type || null
          }
        }

        const textFromMessage = event.message.text?.trim() ?? ""
        const text = textFromMessage || (firstAttachment ? placeholderFromAttachmentType(firstAttachment.type) : "")
        if (!text && !mediaUrl) continue

        // 1) Kritik qism: contact + suhbat + xabar. Xato bo'lsa idempotency
        //    qatori o'chiriladi va 500 qaytariladi (Meta qayta yuboradi).
        let persisted: {
          contactId: string
          conversation: { id: string }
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
          const { contactId } = await ensureInstagramContactIdentity({
            workspaceId,
            senderId,
            ownerId: account.userId ?? null,
          })

          // Suhbat upsert (unreadCount++) va xabar bitta tx'da: xabar yozilmasa
          // unreadCount ham oshmaydi, retry'da ikki marta sanalmaydi.
          persisted = await prisma.$transaction(async (tx: TransactionClient) => {
            const conversation = await tx.conversation.upsert({
              where: {
                workspaceId_channelAccountId_externalChatId: {
                  workspaceId,
                  channelAccountId: account.id,
                  externalChatId: senderId,
                },
              },
              update: {
                lastMessageAt: messageAt,
                unreadCount: { increment: 1 },
                contactId,
                channelAccountId: account.id,
                archivedAt: null,
                deletedAt: null,
                ...startConversationSla(messageAt),
              },
              create: {
                workspaceId,
                channelAccountId: account.id,
                externalChatId: senderId,
                contactId,
                lastMessageAt: messageAt,
                unreadCount: 1,
                ...startConversationSla(messageAt),
              },
              select: { id: true },
            })

            const savedMessage = await tx.message.create({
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

            return { contactId, conversation, savedMessage }
          }, PERSIST_TRANSACTION_OPTIONS)
        } catch (err) {
          if (isMessageAlreadyPersistedError(err)) {
            // Xabar oldingi urinishda allaqachon saqlangan — qayta ishlamaymiz.
            logger.warn(
              { workspaceId, externalEventId },
              "[instagram webhook] message already persisted; acknowledging redelivery"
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

        // 2) Ikkilamchi side-effect'lar: xabar allaqachon saqlangan, shuning
        //    uchun bu yerdagi xato retry'ga olib kelmaydi (aks holda P2002 loop).
        const { contactId, conversation, savedMessage } = persisted
        try {
          // Centralized rejimda yangi suhbat uchun UNASSIGNED Lead yaratamiz.
          // Per-user rejimda hech narsa qilinmaydi (backward compat).
          await ensureLeadForConversation({
            workspaceId,
            conversationId: conversation.id,
            contactId,
            provider: Provider.instagram,
            providerLabel: "Instagram",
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
              hasMedia: Boolean(mediaUrl),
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
          logger.error(
            { err, workspaceId, externalEventId, conversationId: conversation.id },
            "[instagram webhook] post-persist side effects failed"
          )
          await captureError(err, { workspaceId, externalEventId, stage: "post-process" })
        }
      }
    }
  } catch (err) {
    logger.error({ err }, "[instagram webhook] global error")
    return NextResponse.json({ ok: false }, { status: 500 })
  }

  if (failedMessages > 0) {
    return NextResponse.json({ ok: false, failedMessages }, { status: 500 })
  }

  return NextResponse.json({ ok: true })
}
