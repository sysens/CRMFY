import { NextRequest, NextResponse } from "next/server"

import { getAuth } from "@/lib/server/auth"
import { invalidateConversationsCache } from "@/lib/server/cache/workspace-cache"
import { prisma } from "@/lib/server/db"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { broadcastRealtime } from "@/lib/server/realtime"
import { validateCsrfToken } from "@/lib/server/csrf"
import { normalizePublicFileUrl } from "@/lib/server/storage"

type RouteParams = { params: Promise<{ id: string }> }

export async function GET(req: NextRequest, { params }: RouteParams) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "inbox", "view"))) {
    return NextResponse.json({ error: "Missing permission: inbox:view" }, { status: 403 })
  }

  const { id } = await params
  const workspaceId = auth.workspace.id

  const conversation = await prisma.conversation.findFirst({
    where: { id, workspaceId },
    select: {
      id: true,
      externalChatId: true,
      unreadCount: true,
      lastMessageAt: true,
      assignedUserId: true,
      channelAccount: { select: { id: true, name: true, provider: true, userId: true } },
      contact: {
        select: {
          id: true,
          name: true,
          phone: true,
          email: true,
          avatarUrl: true,
        },
      },
      deal: { select: { id: true, title: true, stageId: true } },
    },
  })

  if (!conversation) {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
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

  const { channelAccount, ...conversationBase } = conversation

  return NextResponse.json({
    conversation: {
      ...conversationBase,
      contact: conversationBase.contact
        ? {
            ...conversationBase.contact,
            avatarUrl: normalizePublicFileUrl(conversationBase.contact.avatarUrl),
          }
        : null,
      channel: {
        id: channelAccount.id,
        name: channelAccount.name,
        provider: channelAccount.provider,
      },
    },
  })
}

export async function PATCH(req: NextRequest, { params }: RouteParams) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "inbox", "edit"))) {
    return NextResponse.json({ error: "Missing permission: inbox:edit" }, { status: 403 })
  }

  const { id } = await params
  const workspaceId = auth.workspace.id
  
  let body: { action?: string }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
  }
  
  const { action } = body
  const validActions = ['archive', 'unarchive', 'block', 'unblock']
  if (!action || !validActions.includes(action)) {
    return NextResponse.json({ error: "Invalid action" }, { status: 400 })
  }

  const conversation = await prisma.conversation.findFirst({
    where: { id, workspaceId },
    select: { id: true, assignedUserId: true, channelAccount: { select: { userId: true } } },
  })

  if (!conversation) {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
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

  const updateData: Record<string, Date | null> = {}
  if (action === "archive") updateData.archivedAt = new Date()
  if (action === "unarchive") updateData.archivedAt = null
  if (action === "block") updateData.blockedAt = new Date()
  if (action === "unblock") updateData.blockedAt = null

  const updatedConversation = await prisma.conversation.update({
    where: { id },
    data: updateData,
    select: {
      id: true,
      archivedAt: true,
      blockedAt: true,
      unreadCount: true,
    },
  })

  await Promise.all([
    invalidateConversationsCache(workspaceId),
    broadcastRealtime(workspaceId, {
      type: "conversation_updated",
      payload: {
        conversationId: updatedConversation.id,
        unreadCount: updatedConversation.unreadCount,
        archivedAt: updatedConversation.archivedAt?.toISOString() ?? null,
        blockedAt: updatedConversation.blockedAt?.toISOString() ?? null,
      },
    }),
  ])

  return NextResponse.json({ success: true })
}

export async function DELETE(req: NextRequest, { params }: RouteParams) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "inbox", "delete"))) {
    return NextResponse.json({ error: "Missing permission: inbox:delete" }, { status: 403 })
  }

  const { id } = await params
  const workspaceId = auth.workspace.id

  const conversation = await prisma.conversation.findFirst({
    where: { id, workspaceId },
    select: { id: true, assignedUserId: true, channelAccount: { select: { userId: true } } },
  })

  if (!conversation) {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }
  const canDeleteAllConversations = await hasPermissionForAuth(auth, "inbox:delete_all")
  if (!canDeleteAllConversations) {
    const isAssignedToCurrentUser = conversation.assignedUserId === auth.user.id
    const isOwnUnassigned =
      !conversation.assignedUserId && conversation.channelAccount?.userId === auth.user.id
    if (!isAssignedToCurrentUser && !isOwnUnassigned) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }
  }

  await prisma.$transaction([
    prisma.message.deleteMany({ where: { conversationId: id, workspaceId } }),
    prisma.conversation.delete({ where: { id } }),
  ])

  await Promise.all([
    invalidateConversationsCache(workspaceId),
    broadcastRealtime(workspaceId, {
      type: "conversation_updated",
      payload: {
        conversationId: id,
        deletedAt: new Date().toISOString(),
      },
    }),
  ])

  return NextResponse.json({ success: true })
}
