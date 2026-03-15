import { randomUUID } from "crypto"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { getAppUrlBaseForInternalFetch } from "@/lib/server/app-url"
import { invalidateConversationsCache } from "@/lib/server/cache/workspace-cache"
import { validateCsrfToken } from "@/lib/server/csrf"
import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { logger } from "@/lib/server/logger"
import {
  enqueueOutboundMessage,
  processOutboundMessage,
} from "@/lib/server/outbound"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { broadcastRealtime } from "@/lib/server/realtime"
import { Provider } from "@/lib/shared/prisma-enums"

type RouteParams = { params: Promise<{ id: string }> }

const OUTBOUND_SUPPORTED_PROVIDERS = new Set<Provider>([
  Provider.telegram,
  Provider.whatsapp,
  Provider.instagram,
  Provider.tiktok,
  Provider.httpsms,
])

type SelectedMessage = {
  id: string
  direction: string
  text: string | null
  mediaUrl: string | null
  mediaType: string | null
  mediaGroupId: string | null
  status: string
  createdAt: Date
  externalMessageId: string | null
  callType: string | null
  callDurationSeconds: number | null
}

type ConversationUpdateData = {
  lastMessageAt: Date
  unreadCount: number
  slaStatus: string
  slaBreachAt: null
  firstResponseAt?: Date
}

const messageSelect = {
  id: true,
  direction: true,
  text: true,
  mediaUrl: true,
  mediaType: true,
  mediaGroupId: true,
  status: true,
  createdAt: true,
  externalMessageId: true,
  callType: true,
  callDurationSeconds: true,
}

export async function GET(req: NextRequest, { params }: RouteParams) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "inbox", "view"))) {
    return NextResponse.json({ error: "Missing permission: inbox:view" }, { status: 403 })
  }

  const { id } = await params
  const url = new URL(req.url)
  const limitRaw = Number(url.searchParams.get("limit") ?? "50")
  const limit =
    Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(Math.trunc(limitRaw), 100) : 50
  const cursor = url.searchParams.get("cursor") ?? undefined
  const workspaceId = auth.workspace.id

  const conversation = await prisma.conversation.findFirst({
    where: { id, workspaceId },
    select: {
      id: true,
      assignedUserId: true,
      channelAccount: { select: { userId: true } },
    },
  })

  if (!conversation) {
    return NextResponse.json({ error: "Conversation not found" }, { status: 404 })
  }
  const canViewAllConversations = await hasPermissionForAuth(auth, "inbox:view_all")
  if (!canViewAllConversations) {
    const isAssignedToCurrentUser = conversation.assignedUserId === auth.user.id
    const isOwnUnassigned =
      !conversation.assignedUserId && conversation.channelAccount?.userId === auth.user.id
    if (!isAssignedToCurrentUser && !isOwnUnassigned) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }
  }

  const messages = await prisma.message.findMany({
    where: { conversationId: id, workspaceId, deletedAt: null },
    take: limit + 1,
    cursor: cursor ? { id: cursor } : undefined,
    skip: cursor ? 1 : 0,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      direction: true,
      text: true,
      mediaUrl: true,
      mediaType: true,
      mediaGroupId: true,
      status: true,
      createdAt: true,
      externalMessageId: true,
      callType: true,
      callDurationSeconds: true,
    },
  })

  const hasMore = messages.length > limit
  const data = hasMore ? messages.slice(0, -1) : messages
  const nextCursor = hasMore ? data[data.length - 1]?.id : null

  return NextResponse.json({ messages: data.reverse(), nextCursor })
}

const sendSchema = z.object({
  text: z.string().trim().max(4096).optional().default(""),
  attachments: z
    .array(
      z.object({
        url: z.string().url(),
        mediaType: z.string().trim().min(1).max(255),
        fileName: z.string().trim().min(1).max(255).optional().nullable(),
      })
    )
    .max(10)
    .optional()
    .default([]),
}).refine((value) => value.text.length > 0 || value.attachments.length > 0, {
  message: "Message text or attachment is required",
})

export async function POST(req: NextRequest, { params }: RouteParams) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "inbox", "create"))) {
    return NextResponse.json({ error: "Missing permission: inbox:create" }, { status: 403 })
  }

  const { id } = await params
  const parsed = sendSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid body", issues: parsed.error.flatten() },
      { status: 400 }
    )
  }

  const body = parsed.data
  const workspaceId = auth.workspace.id

  const conversation = await prisma.conversation.findFirst({
    where: { id, workspaceId },
    include: {
      channelAccount: true,
    },
  })

  if (!conversation) {
    return NextResponse.json({ error: "Conversation not found" }, { status: 404 })
  }
  const canCreateAllConversations = await hasPermissionForAuth(auth, "inbox:create_all")
  if (!canCreateAllConversations) {
    const isAssignedToCurrentUser = conversation.assignedUserId === auth.user.id
    const isOwnUnassigned =
      !conversation.assignedUserId && conversation.channelAccount?.userId === auth.user.id
    if (!isAssignedToCurrentUser && !isOwnUnassigned) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }
  }

  const trimmedText = body.text?.trim() ?? ""
  const attachments = body.attachments ?? []
  if (!trimmedText && attachments.length === 0) {
    return NextResponse.json({ error: "Message content is empty" }, { status: 400 })
  }
  if (!OUTBOUND_SUPPORTED_PROVIDERS.has(conversation.channelAccount.provider)) {
    return NextResponse.json(
      {
        error: `Outbound messaging is not supported for provider: ${conversation.channelAccount.provider}`,
      },
      { status: 400 }
    )
  }

  if (attachments.length > 0 && conversation.channelAccount.provider === Provider.tiktok) {
    return NextResponse.json(
      { error: "TikTok uchun media yuborish hozircha qo'llab-quvvatlanmaydi" },
      { status: 400 }
    )
  }

  if (attachments.length > 0 && conversation.channelAccount.provider === Provider.httpsms) {
    return NextResponse.json(
      { error: "SMS uchun media yuborish qo'llab-quvvatlanmaydi" },
      { status: 400 }
    )
  }

  const mediaGroupId = attachments.length > 1 ? `group-${randomUUID()}` : null
  const createdMessages: SelectedMessage[] = await prisma.$transaction(async (tx: TransactionClient) => {
    const selectedMessages: SelectedMessage[] = []

    if (attachments.length > 0) {
      for (const [index, attachment] of attachments.entries()) {
        const createdMessage = await tx.message.create({
          data: {
            workspaceId,
            conversationId: id,
            direction: "out",
            text: index === 0 ? trimmedText : "",
            mediaUrl: attachment.url,
            mediaType: attachment.mediaType,
            mediaGroupId,
            status: "pending",
          },
          select: messageSelect,
        })
        selectedMessages.push(createdMessage)
      }

      return selectedMessages
    }

    const createdMessage = await tx.message.create({
      data: {
        workspaceId,
        conversationId: id,
        direction: "out",
        text: trimmedText,
        status: "pending",
      },
      select: messageSelect,
    })
    return [createdMessage]
  })
  const latestCreatedMessage = createdMessages[createdMessages.length - 1]!

  const updateData: ConversationUpdateData = {
    lastMessageAt: latestCreatedMessage.createdAt,
    unreadCount: 0,
    slaStatus: "ok",
    slaBreachAt: null,
  }
  if (!conversation.firstResponseAt) {
    updateData.firstResponseAt = latestCreatedMessage.createdAt
  }

  await prisma.conversation.update({
    where: { id },
    data: updateData,
  })

  await invalidateConversationsCache(workspaceId)

  const realtimeMessageItems = createdMessages.map((createdMessage: SelectedMessage) => ({
    conversationId: id,
    messageId: createdMessage.id,
    message: createdMessage,
  }))

  broadcastRealtime(workspaceId, {
    type: "message.created",
    payload:
      realtimeMessageItems.length === 1
        ? realtimeMessageItems[0]
        : {
            items: realtimeMessageItems,
          },
  })

  broadcastRealtime(workspaceId, {
    type: "conversation_updated",
    payload: {
      conversationId: id,
      unreadCount: 0,
    },
  })

  for (const createdMessage of createdMessages as SelectedMessage[]) {
    await enqueueOutboundMessage({
      workspaceId,
      conversationId: conversation.id,
      messageId: createdMessage.id,
    })
  }

  try {
    for (const createdMessage of createdMessages as SelectedMessage[]) {
      await processOutboundMessage({
        workspaceId,
        conversationId: conversation.id,
        messageId: createdMessage.id,
      })
    }
  } catch (err) {
    logger.warn(
      {
        err: err instanceof Error ? err.message : String(err),
        messageIds: createdMessages.map((item) => item.id),
      },
      "[inbox/messages] immediate queue processing failed; background worker/cron will continue"
    )
  }

  // Internal queue trigger (fallback when dedicated worker is not running).
  const baseUrl = getAppUrlBaseForInternalFetch(req.nextUrl.origin)
  const cronSecret = process.env.CRON_SECRET
  if (baseUrl && cronSecret) {
    const url = `${baseUrl}/api/cron/process-queues`
    fetch(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${cronSecret}`,
        "X-Cron-Secret": cronSecret,
      },
    })
      .then((res) => {
        if (!res.ok) {
          logger.warn(
            {
              status: res.status,
              statusText: res.statusText,
              messageIds: createdMessages.map((item) => item.id),
            },
            "[inbox/messages] process-queues returned non-OK; queue worker will continue retries"
          )
        }
      })
      .catch((err: unknown) => {
        logger.warn(
          {
            err: err instanceof Error ? err.message : String(err),
            messageIds: createdMessages.map((item) => item.id),
          },
          "[inbox/messages] process-queues trigger failed; queue worker will continue retries"
        )
      })
  }

  const latestMessages = (await prisma.message.findMany({
    where: { id: { in: createdMessages.map((item) => item.id) } },
    select: messageSelect,
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  })) as SelectedMessage[]

  return NextResponse.json({
    messages: latestMessages.length > 0 ? latestMessages : createdMessages,
    message:
      latestMessages.length > 0
        ? latestMessages[latestMessages.length - 1]
        : latestCreatedMessage,
  })
}
