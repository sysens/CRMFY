import { Provider } from "@/lib/shared/prisma-enums"
import { NextRequest, NextResponse } from "next/server"
import crypto from "crypto"

import { prisma } from "@/lib/server/db"
import { captureError } from "@/lib/server/monitoring"
import { getIP, rateLimit } from "@/lib/server/rate-limit"
import { protectWebhookRequest } from "@/lib/server/webhook-security"
import {
  telegramUpdateSchema,
  isDuplicateError,
  recordWebhookLog,
  findOrCreateContact,
  saveIncomingMessage,
  getMediaInfo,
} from "@/lib/server/services/telegram.service"
import { getTelegramAccountDefaultOwnerUserId } from "@/lib/server/telegram-accounts"
import { resolveTelegramWebhookAccount } from "@/lib/server/telegram/webhook-resolution"

type JsonPrimitive = string | number | boolean | null
type JsonValue = JsonPrimitive | JsonObject | JsonValue[]
interface JsonObject {
  [key: string]: JsonValue
}

function secureCompare(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  try {
    return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b))
  } catch {
    return false
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ secret: string }> }) {
  const { secret } = await params
  const secretEnv = process.env.TELEGRAM_WEBHOOK_SECRET
  if (!secretEnv || !secureCompare(secret, secretEnv)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }

  const protectionResponse = await protectWebhookRequest(req, {
    provider: "telegram",
    maxBodyBytes: 128 * 1024,
    maxRequests: 120,
    windowSeconds: 60,
  })
  if (protectionResponse) {
    return protectionResponse
  }

  const rawPayload = (await req.json().catch((): null => null)) as JsonObject | null
  const parsed = telegramUpdateSchema.safeParse(rawPayload)
  if (!parsed.success || !parsed.data.message) {
    return NextResponse.json({ ok: true })
  }

  const update = parsed.data
  const message = update.message!

  const rawChatId = message.chat.id
  if (typeof rawChatId !== 'number' || !Number.isFinite(rawChatId)) {
    return NextResponse.json({ ok: true })
  }
  const chatId = String(rawChatId)
  const ip = getIP(req)
  const rl = await rateLimit({
    key: `tg_webhook:${secret}:${chatId}:${ip}`,
    limit: 60,
    windowSeconds: 60,
    onError: "deny",
  })
  if (!rl.isAllowed) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 })
  }
  const accountResolution = await resolveTelegramWebhookAccount({
    chatId,
    hintedChannelAccountId: null,
    hintedWorkspaceId: null,
  })
  const account = accountResolution.account

  if (!account) {
    if (accountResolution.resolution === "ambiguous") {
      await captureError(new Error("Ambiguous telegram webhook workspace resolution"), {
        chatId,
        workspaceIds: accountResolution.candidateWorkspaceIds,
        activeAccountCount: accountResolution.activeAccountCount,
        stage: "resolve_workspace",
      })
    }
    return NextResponse.json({ ok: true })
  }

  const workspaceId = account.workspaceId
  const ownerUserId = await getTelegramAccountDefaultOwnerUserId(workspaceId, account.id)

  let idempotent: { id: string } | null = null
  try {
    idempotent = await prisma.webhookIdempotency.create({
      data: {
        workspaceId,
        provider: Provider.telegram,
        externalEventId: String(update.update_id),
      },
      select: { id: true },
    })
  } catch (error) {
    if (!isDuplicateError(error)) {
      await captureError(error, { workspaceId, updateId: update.update_id, stage: "idempotency" })
      throw error
    }
  }

  if (!idempotent) {
    await recordWebhookLog({
      workspaceId,
      externalEventId: String(update.update_id),
      status: "deduped",
      deduped: true,
      message: "Duplicate update_id ignored",
    })
    return NextResponse.json({ ok: true, deduped: true })
  }

  const contactName =
    message.chat.username ||
    [message.chat.first_name, message.chat.last_name].filter(Boolean).join(" ") ||
    `Telegram ${chatId}`

  try {
    const contactId = await findOrCreateContact(
      workspaceId,
      chatId,
      contactName,
      message.chat.username,
      ownerUserId
    )

    const { conversationId, messageId } = await saveIncomingMessage({
        workspaceId,
        accountId: account.id,
        chatId,
        ownerId: ownerUserId,
        contactId,
        message,
      })

    const mediaInfo = getMediaInfo(message)
    await recordWebhookLog({
      workspaceId,
      externalEventId: String(update.update_id),
      status: "processed",
      message: "Inbound telegram message processed",
      metadata: {
        conversationId,
        messageId,
        externalMessageId: String(message.message_id),
        mediaGroupId: message.media_group_id,
        chatId,
        hasMedia: !!mediaInfo,
      },
    })

    return NextResponse.json({ ok: true })
  } catch (err) {
    await recordWebhookLog({
      workspaceId,
      externalEventId: String(update.update_id),
      status: "error",
      message: err instanceof Error ? err.message : "Unknown error",
    }).catch(() => {})

    await captureError(err, { workspaceId, updateId: update.update_id, stage: "process" })

    if (idempotent?.id) {
      await prisma.webhookIdempotency.delete({ where: { id: idempotent.id } }).catch(() => {})
    }

    return NextResponse.json({ ok: false }, { status: 500 })
  }
}
