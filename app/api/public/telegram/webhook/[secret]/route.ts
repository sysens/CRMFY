import { Provider } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"
import crypto from "crypto"

import { prisma } from "@/lib/server/db"
import { captureError } from "@/lib/server/monitoring"
import { rateLimit } from "@/lib/server/rate-limit"
import {
  telegramUpdateSchema,
  isDuplicateError,
  recordWebhookLog,
  findOrCreateContact,
  saveIncomingMessage,
  getMediaInfo,
} from "@/lib/server/services/telegram.service"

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

  const rl = await rateLimit({ key: `tg_webhook:${secret}`, limit: 60, windowSeconds: 60 })
  if (!rl.isAllowed) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 })
  }

  const parsed = telegramUpdateSchema.safeParse(await req.json().catch(() => null))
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

  const existingIdentities = await prisma.contactIdentity.findMany({
    where: {
      provider: Provider.telegram,
      externalId: chatId,
      workspace: {
        channelAccounts: {
          some: {
            provider: Provider.telegram,
            status: { in: ["connected", "active"] },
          },
        },
      },
    },
    select: {
      workspaceId: true,
    },
  })

  const candidateWorkspaceIds = Array.from(
    new Set(existingIdentities.map((identity) => identity.workspaceId))
  )

  if (candidateWorkspaceIds.length > 1) {
    await captureError(new Error("Ambiguous telegram webhook workspace resolution"), {
      chatId,
      workspaceIds: candidateWorkspaceIds,
      stage: "resolve_workspace",
    })
    return NextResponse.json({ ok: true })
  }

  let account
  if (candidateWorkspaceIds.length === 1) {
    account = await prisma.channelAccount.findFirst({
      where: {
        workspaceId: candidateWorkspaceIds[0],
        provider: Provider.telegram,
        status: { in: ["connected", "active"] },
      },
    })
  } else {
    const accounts = await prisma.channelAccount.findMany({
      where: { provider: Provider.telegram, status: { in: ["connected", "active"] } },
      select: { id: true, workspaceId: true },
      take: 2,
    })
    if (accounts.length !== 1) {
      return NextResponse.json({ ok: true })
    }
    account = await prisma.channelAccount.findUnique({ where: { id: accounts[0].id } })
  }

  if (!account) {
    return NextResponse.json({ ok: true })
  }

  const workspaceId = account.workspaceId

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
      account.userId
    )

    const { conversationId, messageId } = await saveIncomingMessage({
        workspaceId,
        accountId: account.id,
        chatId,
        ownerId: account.userId,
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
