import { Provider } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"
import crypto from "crypto"

import { prisma } from "@/lib/server/db"
import { captureError } from "@/lib/server/monitoring"
import { getIP, rateLimit } from "@/lib/server/rate-limit"
import {
  telegramUpdateSchema,
  isDuplicateError,
  recordWebhookLog,
  findOrCreateContact,
  saveIncomingMessage,
  getMediaInfo,
} from "@/lib/server/services/telegram.service"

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

function pickString(source: JsonObject | null, ...keys: string[]): string | null {
  if (!source) return null
  for (const key of keys) {
    const value = source[key]
    if (typeof value === "string" && value.trim().length > 0) {
      return value.trim()
    }
  }
  return null
}

async function resolveTelegramWebhookAccount(params: {
  chatId: string
  hintedChannelAccountId: string | null
  hintedWorkspaceId: string | null
}): Promise<
  | {
      account: {
        id: string
        workspaceId: string
        userId: string | null
      }
      resolution: "hint" | "identity" | "conversation" | "single-active"
    }
  | {
      account: null
      resolution: "none" | "ambiguous"
      candidateWorkspaceIds: string[]
      activeAccountCount: number
    }
> {
  if (params.hintedChannelAccountId) {
    const hintedAccount = await prisma.channelAccount.findFirst({
      where: {
        id: params.hintedChannelAccountId,
        provider: Provider.telegram,
        status: { in: ["connected", "active"] },
        ...(params.hintedWorkspaceId ? { workspaceId: params.hintedWorkspaceId } : {}),
      },
      select: {
        id: true,
        workspaceId: true,
        userId: true,
      },
    })

    if (hintedAccount) {
      return {
        account: hintedAccount,
        resolution: "hint",
      }
    }
  }

  const [existingIdentities, existingConversations] = await Promise.all([
    prisma.contactIdentity.findMany({
      where: {
        provider: Provider.telegram,
        externalId: params.chatId,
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
    }),
    prisma.conversation.findMany({
      where: {
        externalChatId: params.chatId,
        channelAccount: {
          provider: Provider.telegram,
          status: { in: ["connected", "active"] },
        },
      },
      select: {
        workspaceId: true,
      },
    }),
  ])

  const candidateWorkspaceIds = Array.from(
    new Set([
      ...existingIdentities.map((identity) => identity.workspaceId),
      ...existingConversations.map((conversation) => conversation.workspaceId),
      ...(params.hintedWorkspaceId ? [params.hintedWorkspaceId] : []),
    ])
  )

  if (candidateWorkspaceIds.length === 1) {
    const account = await prisma.channelAccount.findFirst({
      where: {
        workspaceId: candidateWorkspaceIds[0],
        provider: Provider.telegram,
        status: { in: ["connected", "active"] },
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        workspaceId: true,
        userId: true,
      },
    })

    if (account) {
      return {
        account,
        resolution: existingIdentities.length > 0 ? "identity" : "conversation",
      }
    }
  }

  if (candidateWorkspaceIds.length > 1) {
    return {
      account: null,
      resolution: "ambiguous",
      candidateWorkspaceIds,
      activeAccountCount: 0,
    }
  }

  const activeAccounts = await prisma.channelAccount.findMany({
    where: {
      provider: Provider.telegram,
      status: { in: ["connected", "active"] },
    },
    orderBy: { createdAt: "desc" },
    take: 2,
    select: {
      id: true,
      workspaceId: true,
      userId: true,
    },
  })

  if (activeAccounts.length === 1 && activeAccounts[0]) {
    return {
      account: activeAccounts[0],
      resolution: "single-active",
    }
  }

  return {
    account: null,
    resolution: activeAccounts.length > 1 ? "ambiguous" : "none",
    candidateWorkspaceIds,
    activeAccountCount: activeAccounts.length,
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ secret: string }> }) {
  const { secret } = await params
  const secretEnv = process.env.TELEGRAM_WEBHOOK_SECRET
  if (!secretEnv || !secureCompare(secret, secretEnv)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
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
  const hintedChannelAccountId =
    pickString(rawPayload, "channelAccountId", "accountId") ??
    pickString(
      rawPayload && typeof rawPayload.meta === "object" && !Array.isArray(rawPayload.meta)
        ? (rawPayload.meta as JsonObject)
        : null,
      "channelAccountId",
      "accountId"
    )
  const hintedWorkspaceId =
    pickString(rawPayload, "workspaceId") ??
    pickString(
      rawPayload && typeof rawPayload.meta === "object" && !Array.isArray(rawPayload.meta)
        ? (rawPayload.meta as JsonObject)
        : null,
      "workspaceId"
    )

  const accountResolution = await resolveTelegramWebhookAccount({
    chatId,
    hintedChannelAccountId,
    hintedWorkspaceId,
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
