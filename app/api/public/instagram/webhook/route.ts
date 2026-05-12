import { PrismaClientKnownRequestError } from "@prisma/client/runtime/library"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { prisma } from "@/lib/server/db"
import { ensureLeadSource } from "@/lib/server/lead-sources"
import { ensureLeadForConversation } from "@/lib/server/services/inbox-lead-bridge"
import { emitEvent, recordTimelineEvent } from "@/lib/server/events"
import { captureError } from "@/lib/server/monitoring"
import { broadcastRealtime } from "@/lib/server/realtime"
import { logger } from "@/lib/server/logger"
import { decryptSecret } from "@/lib/server/crypto"
import { uploadRemoteMediaToR2 } from "@/lib/server/media-storage"
import { resolveConnectedAccountResolution } from "@/lib/server/channel-account-resolution"
import { protectWebhookRequest } from "@/lib/server/webhook-security"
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
  return error instanceof PrismaClientKnownRequestError && error.code === "P2002"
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
    return { contactId: existingIdentity.contactId }
  }

  const leadSource = await ensureLeadSource(params.workspaceId, "instagram", "Instagram")

  try {
    return await prisma.$transaction(async (tx: TransactionClient) => {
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

  if (mode === "subscribe" && challenge && token && verifyToken && token === verifyToken) {
    return new Response(challenge, { status: 200 })
  }

  return NextResponse.json({ error: "Invalid token" }, { status: 403 })
}

import { verifyMetaSignature } from "@/lib/server/webhook-verification"

export async function POST(req: NextRequest) {
  try {
    const protectionResponse = await protectWebhookRequest(req, {
      provider: "instagram",
      maxBodyBytes: 192 * 1024,
      maxRequests: 120,
      windowSeconds: 60,
    })
    if (protectionResponse) {
      return protectionResponse
    }

    const rawBody = await req.text()
    const signature = req.headers.get("x-hub-signature-256") || ""
    const appSecret = process.env.FACEBOOK_APP_SECRET || process.env.INSTAGRAM_APP_SECRET

    if (!appSecret) {
      logger.error("[instagram webhook] FACEBOOK_APP_SECRET/INSTAGRAM_APP_SECRET is not configured")
      return NextResponse.json({ error: "Webhook not configured" }, { status: 503 })
    }

    if (!verifyMetaSignature(rawBody, signature, appSecret)) {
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

        try {
          const { contactId } = await ensureInstagramContactIdentity({
            workspaceId,
            senderId,
            ownerId: account.userId ?? null,
          })

          const conversation = await prisma.conversation.upsert({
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
