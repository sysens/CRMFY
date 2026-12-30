import { Provider } from "@/lib/shared/prisma-enums"
import { NextRequest, NextResponse } from "next/server"
import { createHash } from "node:crypto"

import { prisma } from "@/lib/server/db"
import { logger } from "@/lib/server/logger"
import { captureError } from "@/lib/server/monitoring"
import { getIP, rateLimit } from "@/lib/server/rate-limit"
import { protectWebhookRequest, readWebhookBodyWithLimit } from "@/lib/server/webhook-security"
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
import { secureCompareSecret } from "@/lib/server/telegram/secure-compare"

type JsonPrimitive = string | number | boolean | null
type JsonValue = JsonPrimitive | JsonObject | JsonValue[]
interface JsonObject {
  [key: string]: JsonValue
}

const TELEGRAM_WEBHOOK_MAX_BODY_BYTES = 128 * 1024
/** Telegram sends setWebhook's `secret_token` back in this header on every update. */
const TELEGRAM_SECRET_TOKEN_HEADER = "x-telegram-bot-api-secret-token"

let missingSecretTokenWarned = false

function hashKeyPart(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 32)
}

function parseJsonObject(text: string): JsonObject | null {
  if (!text) return null
  try {
    const value = JSON.parse(text) as JsonValue
    return value && typeof value === "object" && !Array.isArray(value) ? (value as JsonObject) : null
  } catch {
    return null
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ secret: string }> }) {
  const { secret } = await params
  const secretEnv = process.env.TELEGRAM_WEBHOOK_SECRET
  if (!secretEnv || !secureCompareSecret(secret, secretEnv)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }

  const expectedSecretToken = process.env.TELEGRAM_WEBHOOK_SECRET_TOKEN?.trim()
  if (expectedSecretToken) {
    if (!secureCompareSecret(req.headers.get(TELEGRAM_SECRET_TOKEN_HEADER), expectedSecretToken)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }
  } else if (!missingSecretTokenWarned) {
    missingSecretTokenWarned = true
    logger.warn(
      "TELEGRAM_WEBHOOK_SECRET_TOKEN is not configured; X-Telegram-Bot-Api-Secret-Token header is not verified"
    )
  }

  const protectionResponse = await protectWebhookRequest(req, {
    provider: "telegram",
    maxBodyBytes: TELEGRAM_WEBHOOK_MAX_BODY_BYTES,
    maxRequests: 120,
    windowSeconds: 60,
    // Bucket per webhook URL instead of the shared Telegram egress IPs.
    rateLimitKey: `telegram-webhook:${secret}`,
  })
  if (protectionResponse) {
    return protectionResponse
  }

  const body = await readWebhookBodyWithLimit(req, TELEGRAM_WEBHOOK_MAX_BODY_BYTES)
  if (!body.ok) {
    return body.response
  }

  const rawPayload = parseJsonObject(body.text)
  const parsed = telegramUpdateSchema.safeParse(rawPayload)
  if (!parsed.success || !parsed.data.message) {
    return NextResponse.json({ ok: true })
  }

  const update = parsed.data
  const message = update.message!

  // Only a private chat is a customer: a group would become a contact and a lead.
  if (message.chat.type && message.chat.type !== "private") {
    return NextResponse.json({ ok: true })
  }

  const rawChatId = message.chat.id
  if (typeof rawChatId !== 'number' || !Number.isFinite(rawChatId)) {
    return NextResponse.json({ ok: true })
  }
  const chatId = String(rawChatId)
  const ip = getIP(req)
  const rl = await rateLimit({
    key: `tg_webhook:${hashKeyPart(secret)}:${chatId}:${ip}`,
    limit: 60,
    windowSeconds: 60,
    onError: "deny",
  })
  if (!rl.isAllowed) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 })
  }
  // Optional deployment-level binding of this webhook URL to one bot channel account.
  const boundChannelAccountId = process.env.TELEGRAM_WEBHOOK_CHANNEL_ACCOUNT_ID?.trim() || null
  const accountResolution = await resolveTelegramWebhookAccount({
    chatId,
    hintedChannelAccountId: boundChannelAccountId,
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
    // Never guess a tenant: unresolved updates are acknowledged (no Telegram retries) and dropped.
    logger.warn(
      {
        chatId,
        updateId: update.update_id,
        resolution: accountResolution.resolution,
        bound: Boolean(boundChannelAccountId),
      },
      "Telegram webhook update ignored: no matching bot channel account"
    )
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
    [message.chat.first_name, message.chat.last_name].filter(Boolean).join(" ") ||
    message.chat.username ||
    `Telegram ${chatId}`

  try {
    const contactId = await findOrCreateContact(
      workspaceId,
      chatId,
      contactName,
      message.chat.username,
      ownerUserId
    )

    const { conversationId, messageId, duplicate } = await saveIncomingMessage({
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
      status: duplicate ? "deduped" : "processed",
      deduped: duplicate === true,
      message: duplicate ? "Duplicate telegram message ignored" : "Inbound telegram message processed",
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
