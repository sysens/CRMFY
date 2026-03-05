import { Prisma } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { invalidateConversationsCache } from "@/lib/server/cache/workspace-cache"
import { validateCsrfToken } from "@/lib/server/csrf"
import { prisma } from "@/lib/server/db"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { broadcastConversationUpdated } from "@/lib/server/realtime"
import { markTelegramChatRead } from "@/lib/server/telegram/messaging/sender"

type RouteParams = { params: Promise<{ id: string }> }

const markReadSchema = z.object({
  lastMessageAt: z.string().datetime().nullable().optional(),
})

export async function POST(req: NextRequest, { params }: RouteParams) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "inbox", "edit"))) {
    return NextResponse.json({ error: "Missing permission: inbox:edit" }, { status: 403 })
  }

  const parsedBody = markReadSchema.safeParse(await req.json().catch(() => ({})))
  if (!parsedBody.success) {
    return NextResponse.json(
      { error: "Invalid body", issues: parsedBody.error.flatten() },
      { status: 400 }
    )
  }

  const { id } = await params
  const workspaceId = auth.workspace.id

  const conversation = await prisma.conversation.findFirst({
    where: { id, workspaceId },
    include: { channelAccount: true },
  })

  if (!conversation) {
    return NextResponse.json({ error: "Conversation not found" }, { status: 404 })
  }

  const canEditAllConversations = await hasPermissionForAuth(auth, "inbox:edit_all")
  if (!canEditAllConversations) {
    const isAssignedToCurrentUser = conversation.assignedUserId === auth.user.id
    const isOwnUnassigned =
      !conversation.assignedUserId && conversation.channelAccount?.userId === auth.user.id
    if (!isAssignedToCurrentUser && !isOwnUnassigned) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }
  }

  const requestedCutoff = parsedBody.data.lastMessageAt
    ? new Date(parsedBody.data.lastMessageAt)
    : conversation.lastMessageAt

  try {
    const readWhere: Prisma.ConversationWhereInput = {
      id: conversation.id,
      unreadCount: { gt: 0 },
    }

    if (requestedCutoff) {
      readWhere.OR = [{ lastMessageAt: { lte: requestedCutoff } }, { lastMessageAt: null }]
    }

    const updated = await prisma.conversation.updateMany({
      where: readWhere,
      data: { unreadCount: 0 },
    })

    const latestConversation = await prisma.conversation.findUnique({
      where: { id: conversation.id },
      select: { id: true, unreadCount: true },
    })

    if (updated.count > 0) {
      await Promise.all([
        broadcastConversationUpdated(workspaceId, conversation.id, {
          unreadCount: 0,
        }),
        invalidateConversationsCache(workspaceId),
      ])

      if (conversation.channelAccount?.provider === "telegram") {
        await markTelegramChatRead(
          conversation.channelAccount.id,
          conversation.externalChatId,
          workspaceId
        )
      }
    }

    return NextResponse.json({
      success: true,
      provider: conversation.channelAccount?.provider,
      readApplied: updated.count > 0,
      unreadCount: latestConversation?.unreadCount ?? 0,
    })
  } catch {
    return NextResponse.json(
      { error: "Failed to mark conversation as read" },
      { status: 500 }
    )
  }
}
