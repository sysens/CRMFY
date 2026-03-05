import { Prisma, Provider } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { getAppUrlBaseForInternalFetch } from "@/lib/server/app-url"
import { prisma } from "@/lib/server/db"
import {
  OUTBOUND_MESSAGE_QUEUE,
  enqueueOutboundMessage,
  processOutboundMessage,
  type OutboundMessageJob,
} from "@/lib/server/outbound"
import { processQueueOnce } from "@/lib/server/queue"
import { broadcastRealtime } from "@/lib/server/realtime"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { logger } from "@/lib/server/logger"
import { validateCsrfToken } from "@/lib/server/csrf"
import { invalidateConversationsCache } from "@/lib/server/cache/workspace-cache"

type RouteParams = { params: Promise<{ id: string }> }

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
    Number.isFinite(limitRaw) && limitRaw > 0
      ? Math.min(Math.trunc(limitRaw), 100)
      : 50
  const cursor = url.searchParams.get("cursor") ?? undefined
  const workspaceId = auth.workspace.id

  const conversation = await prisma.conversation.findFirst({
    where: { id, workspaceId },
    select: {
      id: true,
      assignedUserId: true,
      unreadCount: true,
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

  if (conversation.unreadCount > 0) {
    await prisma.conversation.update({
      where: { id: conversation.id },
      data: { unreadCount: 0 },
    })

    await Promise.all([
      broadcastRealtime(workspaceId, {
        type: "conversation_updated",
        payload: {
          conversationId: conversation.id,
          unreadCount: 0,
        },
      }),
      invalidateConversationsCache(workspaceId),
    ])
  }

  const hasMore = messages.length > limit
  const data = hasMore ? messages.slice(0, -1) : messages
  const nextCursor = hasMore ? data[data.length - 1]?.id : null

  return NextResponse.json({ messages: data.reverse(), nextCursor })
}

const sendSchema = z.object({
  text: z.string().min(1).max(4096),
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
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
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

  const trimmedText = body.text.trim()
  if (!trimmedText) {
    return NextResponse.json({ error: "Message text is empty" }, { status: 400 })
  }

    const message = await prisma.message.create({
      data: {
        workspaceId,
        conversationId: id,
        direction: "out",
        text: trimmedText,
        status: "pending",
      },
      select: {
        id: true,
        direction: true,
        text: true,
        status: true,
        createdAt: true,
      },
    })

    // Update conversation and SLA
      const updateData: Prisma.ConversationUpdateInput = {
        lastMessageAt: message.createdAt,
        unreadCount: 0,
        slaStatus: "ok",
        slaBreachAt: null
      }
      
      if (!conversation.firstResponseAt) {
        updateData.firstResponseAt = message.createdAt
      }

    await prisma.conversation.update({
      where: { id },
      data: updateData
    })

  await invalidateConversationsCache(workspaceId)

  broadcastRealtime(workspaceId, {
    type: "message.created",
    payload: {
      conversationId: id,
      messageId: message.id,
      message,
    },
  })

  broadcastRealtime(workspaceId, {
    type: "conversation_updated",
    payload: {
      conversationId: id,
      unreadCount: 0,
    },
  })

  if (
    conversation.channelAccount.provider === Provider.telegram ||
    conversation.channelAccount.provider === Provider.whatsapp ||
    conversation.channelAccount.provider === Provider.instagram ||
    conversation.channelAccount.provider === Provider.tiktok
  ) {
    const outboundJob: OutboundMessageJob = {
      workspaceId,
      conversationId: conversation.id,
      messageId: message.id,
    }
    await enqueueOutboundMessage(outboundJob)

    const OUTBOUND_AWAIT_MS = 8000
    const sentPromise = processOutboundMessage(outboundJob)
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('outbound_timeout')), OUTBOUND_AWAIT_MS)
    )
    try {
      await Promise.race([sentPromise, timeoutPromise])
      const updated = await prisma.message.findUnique({
        where: { id: message.id },
        select: { id: true, direction: true, text: true, status: true, createdAt: true },
      })
      if (updated) return NextResponse.json({ message: updated })
    } catch (err) {
      if ((err as Error)?.message !== 'outbound_timeout') {
        logger.warn(
          { err: err instanceof Error ? err.message : String(err), messageId: message.id },
          '[inbox/messages] processOutboundMessage failed; realtime will update status'
        )
      }
    }

    // Eski joblarni ham qayta ishlash (navbatni tozalash)
    void processQueueOnce(
      OUTBOUND_MESSAGE_QUEUE,
      (data) => processOutboundMessage(data as OutboundMessageJob),
      1
    )

    // Chiquvchi xabar yuborilishi uchun navbatni darhol qayta ishlashni trigger qilamiz
    // (tashqi cron bo‘lmasa ham xabar ketadi). Internal fetch uchun dev da http ishlatamiz (ERR_SSL_PACKET_LENGTH_TOO_LONG oldini olish).
    const baseUrl = getAppUrlBaseForInternalFetch(req.nextUrl.origin)
    const cronSecret = process.env.CRON_SECRET
    if (baseUrl && cronSecret) {
      const url = `${baseUrl}/api/cron/process-queues`
      fetch(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${cronSecret}`,
          'X-Cron-Secret': cronSecret,
        },
      })
        .then((res) => {
          if (!res.ok) {
            logger.warn(
              { status: res.status, statusText: res.statusText, messageId: message.id },
              '[inbox/messages] process-queues returned non-OK; queue will be processed by cron or next trigger'
            )
          }
        })
        .catch((err) => {
          logger.warn(
            { err: err instanceof Error ? err.message : String(err), messageId: message.id },
            '[inbox/messages] process-queues trigger failed; queue will be processed by cron or next trigger'
          )
        })
    }

    return NextResponse.json({ message })
  }

  return NextResponse.json({ message })
}
