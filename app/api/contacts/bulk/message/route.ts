import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { invalidateConversationsCache } from "@/lib/server/cache/workspace-cache"
import { prisma } from "@/lib/server/db"
import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { logger } from "@/lib/server/logger"
import { enqueueOutboundMessage } from "@/lib/server/outbound"
import { hasPermissionForAuth } from "@/lib/server/permissions"
import { redis } from "@/lib/server/redis"
import { Direction, MessageStatus, Provider } from "@/lib/shared/prisma-enums"

/**
 * Ommaviy xabar yuborish.
 *
 * Avval 100 tagacha xabar so'rov ichida sinxron yuborilardi (timeout/qayta urinishda
 * dublikatlar), Zernio orqali ulangan IG/FB akkauntlar esa to'g'ridan-to'g'ri Meta
 * yo'li bilan (Zernio kaliti bearer sifatida) yuborilardi. Endi:
 * - `Idempotency-Key` sarlavhasi (yoki body `batchId`) majburiy — takroriy so'rov
 *   oldingi natijani qaytaradi, parallel takror esa 409 oladi;
 * - har bir kontakt uchun `pending` Message yaratiladi va mavjud outbound navbatiga
 *   qo'yiladi — provayder tanlash (shu jumladan `isZernioInboxAccount`) yagona
 *   `processOutboundMessage` yo'lida bajariladi.
 */

const OUTBOUND_SUPPORTED_PROVIDERS: ReadonlySet<Provider> = new Set<Provider>([
  Provider.telegram,
  Provider.whatsapp,
  Provider.instagram,
  Provider.facebook,
  Provider.tiktok,
  Provider.httpsms,
])

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/
const IDEMPOTENCY_TTL_SECONDS = 24 * 60 * 60
const IDEMPOTENCY_PROCESSING_TTL_SECONDS = 10 * 60

const bulkMessageSchema = z.object({
  contactIds: z.array(z.string().trim().min(1).max(128)).min(1).max(100),
  text: z.string().trim().min(1).max(4096),
  provider: z.nativeEnum(Provider).optional(),
  batchId: z.string().regex(IDEMPOTENCY_KEY_PATTERN).optional(),
})

interface BulkSendResult {
  contactId: string
  success: boolean
  queued: boolean
  error?: string
  messageId?: string
  conversationId?: string
}

interface BulkSendResponse {
  batchId: string
  successCount: number
  queuedCount: number
  errorCount: number
  total: number
  results: BulkSendResult[]
}

type IdempotencyRecord =
  | { status: "processing" }
  | { status: "done"; response: BulkSendResponse }

interface BulkMessageContact {
  id: string
  conversations: Array<{
    id: string
    channelAccount: {
      id: string
      provider: Provider
    } | null
  }>
}

function parseIdempotencyRecord(value: unknown): IdempotencyRecord | null {
  const parsed = typeof value === "string"
    ? (() => {
        try {
          return JSON.parse(value) as unknown
        } catch {
          return null
        }
      })()
    : value
  if (typeof parsed !== "object" || parsed === null) return null
  const record = parsed as { status?: unknown; response?: unknown }
  if (record.status === "processing") return { status: "processing" }
  if (record.status === "done" && typeof record.response === "object" && record.response !== null) {
    return { status: "done", response: record.response as BulkSendResponse }
  }
  return null
}

export async function POST(req: NextRequest) {
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!auth.membership) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const [canViewContacts, canSendBulkMessages] = await Promise.all([
    hasPermissionForAuth(auth, "contacts:view_all"),
    hasPermissionForAuth(auth, "inbox:create_all"),
  ])

  if (!canViewContacts) {
    return NextResponse.json({ error: "Forbidden: Missing permission contacts:view_all" }, { status: 403 })
  }
  if (!canSendBulkMessages) {
    return NextResponse.json({ error: "Forbidden: Missing permission inbox:create_all" }, { status: 403 })
  }

  const parsed = bulkMessageSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const idempotencyKey = req.headers.get("idempotency-key")?.trim() || parsed.data.batchId
  if (!idempotencyKey || !IDEMPOTENCY_KEY_PATTERN.test(idempotencyKey)) {
    return NextResponse.json(
      { error: "Idempotency-Key sarlavhasi (yoki batchId) talab qilinadi (8-128 belgi: A-Z, a-z, 0-9, . _ : -)" },
      { status: 400 }
    )
  }

  const { contactIds, text, provider: preferredProvider } = parsed.data
  const workspaceId = auth.workspace.id
  const idempotencyRedisKey = `idem:bulk-message:${workspaceId}:${auth.user.id}:${idempotencyKey}`

  let acquired: unknown
  try {
    acquired = await redis.set(idempotencyRedisKey, JSON.stringify({ status: "processing" }), {
      nx: true,
      ex: IDEMPOTENCY_PROCESSING_TTL_SECONDS,
    })
  } catch (error) {
    logger.error({ err: error, workspaceId }, "[bulk-message] idempotency store unavailable")
    return NextResponse.json({ error: "Xizmat vaqtincha mavjud emas, keyinroq qayta urining" }, { status: 503 })
  }

  if (acquired !== "OK") {
    const existing = parseIdempotencyRecord(await redis.get(idempotencyRedisKey).catch(() => null))
    if (existing?.status === "done") {
      return NextResponse.json(existing.response, {
        status: 202,
        headers: { "Idempotent-Replayed": "true" },
      })
    }
    return NextResponse.json(
      { error: "Ushbu batch allaqachon qayta ishlanmoqda", batchId: idempotencyKey },
      { status: 409 }
    )
  }

  try {
    const uniqueContactIds = Array.from(new Set(contactIds))
    const contacts = (await prisma.contact.findMany({
      where: {
        id: { in: uniqueContactIds },
        workspaceId,
        deletedAt: null,
      },
      select: {
        id: true,
        conversations: {
          where: { deletedAt: null, blockedAt: null },
          orderBy: { lastMessageAt: "desc" },
          take: 1,
          select: {
            id: true,
            channelAccount: {
              select: {
                id: true,
                provider: true,
              },
            },
          },
        },
      },
    })) as BulkMessageContact[]

    const results: BulkSendResult[] = []
    const plannedSends: Array<{ contactId: string; conversationId: string }> = []

    for (const contact of contacts) {
      const conversation = contact.conversations[0]
      if (!conversation || !conversation.channelAccount) {
        results.push({ contactId: contact.id, success: false, queued: false, error: "No conversation found" })
        continue
      }

      const provider = conversation.channelAccount.provider
      if (preferredProvider && provider !== preferredProvider) {
        results.push({
          contactId: contact.id,
          success: false,
          queued: false,
          error: `Provider mismatch: expected ${preferredProvider}, got ${provider}`,
        })
        continue
      }
      if (!OUTBOUND_SUPPORTED_PROVIDERS.has(provider)) {
        results.push({ contactId: contact.id, success: false, queued: false, error: `Unsupported provider: ${provider}` })
        continue
      }

      plannedSends.push({ contactId: contact.id, conversationId: conversation.id })
    }

    const createdMessages =
      plannedSends.length > 0
        ? await prisma.$transaction(
            plannedSends.map((send) =>
              prisma.message.create({
                data: {
                  workspaceId,
                  conversationId: send.conversationId,
                  direction: Direction.out,
                  text,
                  status: MessageStatus.pending,
                },
                select: { id: true, conversationId: true, createdAt: true },
              })
            )
          )
        : []

    for (const [index, send] of plannedSends.entries()) {
      const message = createdMessages[index]
      if (!message) {
        results.push({ contactId: send.contactId, success: false, queued: false, error: "Message creation failed" })
        continue
      }

      try {
        await enqueueOutboundMessage({
          workspaceId,
          conversationId: send.conversationId,
          messageId: message.id,
        })
        results.push({
          contactId: send.contactId,
          success: true,
          queued: true,
          messageId: message.id,
          conversationId: send.conversationId,
        })
      } catch (error) {
        logger.error(
          { err: error, contactId: send.contactId, messageId: message.id, workspaceId },
          "[bulk-message] failed to enqueue outbound message"
        )
        await prisma.message
          .update({ where: { id: message.id }, data: { status: MessageStatus.failed } })
          .catch(() => undefined)
        results.push({
          contactId: send.contactId,
          success: false,
          queued: false,
          error: "Failed to enqueue message",
          messageId: message.id,
          conversationId: send.conversationId,
        })
      }
    }

    if (createdMessages.length > 0) {
      // Navbatga qo'yilgandan keyin — bu bosqichdagi xato dublikat yuborishga olib kelmasin.
      await prisma
        .$transaction(
          createdMessages.map((message) =>
            prisma.conversation.updateMany({
              where: { id: message.conversationId, workspaceId },
              data: { lastMessageAt: message.createdAt },
            })
          )
        )
        .catch((error: unknown) => {
          logger.warn({ err: error, workspaceId }, "[bulk-message] failed to bump conversation lastMessageAt")
        })
      await invalidateConversationsCache(workspaceId).catch(() => undefined)
    }

    const queuedCount = results.filter((result) => result.queued).length
    const response: BulkSendResponse = {
      batchId: idempotencyKey,
      successCount: queuedCount,
      queuedCount,
      errorCount: results.length - queuedCount,
      total: contacts.length,
      results,
    }

    await redis
      .set(idempotencyRedisKey, JSON.stringify({ status: "done", response } satisfies IdempotencyRecord), {
        ex: IDEMPOTENCY_TTL_SECONDS,
      })
      .catch((error: unknown) => {
        logger.warn({ err: error, workspaceId }, "[bulk-message] failed to persist idempotency result")
      })

    return NextResponse.json(response, { status: 202 })
  } catch (error) {
    // Hech narsa navbatga qo'yilmagan bo'lishi mumkin — mijoz shu kalit bilan qayta urina olsin.
    await redis.del(idempotencyRedisKey).catch(() => undefined)
    logger.error({ err: error, workspaceId }, "[bulk-message] bulk send failed")
    return NextResponse.json({ error: "Ommaviy xabar yuborishda xatolik" }, { status: 500 })
  }
}
