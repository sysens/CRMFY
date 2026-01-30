import { NextRequest, NextResponse } from "next/server"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { isAgent } from "@/lib/server/tenant"

type RouteParams = { params: Promise<{ id: string }> }

export async function GET(req: NextRequest, { params }: RouteParams) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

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
      contact: { select: { id: true, name: true, phone: true, email: true, avatarUrl: true } },
      deal: { select: { id: true, title: true, stageId: true } },
      channelAccount: { select: { id: true, name: true, provider: true } },
    },
  })

  if (!conversation) {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }
  if (isAgent(auth) && conversation.assignedUserId !== auth.user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  return NextResponse.json({ conversation })
}

export async function PATCH(req: NextRequest, { params }: RouteParams) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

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
  })

  if (!conversation) {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }

  if (isAgent(auth) && conversation.assignedUserId !== auth.user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const updateData: Record<string, Date | null> = {}
  if (action === "archive") updateData.archivedAt = new Date()
  if (action === "unarchive") updateData.archivedAt = null
  if (action === "block") updateData.blockedAt = new Date()
  if (action === "unblock") updateData.blockedAt = null

  await prisma.conversation.update({
    where: { id },
    data: updateData,
  })

  return NextResponse.json({ success: true })
}

export async function DELETE(req: NextRequest, { params }: RouteParams) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id } = await params
  const workspaceId = auth.workspace.id

  const conversation = await prisma.conversation.findFirst({
    where: { id, workspaceId },
    select: { id: true, assignedUserId: true },
  })

  if (!conversation) {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }
  if (isAgent(auth) && conversation.assignedUserId !== auth.user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  await prisma.$transaction([
    prisma.message.deleteMany({ where: { conversationId: id, workspaceId } }),
    prisma.conversation.delete({ where: { id } }),
  ])

  return NextResponse.json({ success: true })
}