import { NextRequest, NextResponse } from "next/server"
import { Prisma } from "@prisma/client"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "inbox", "view"))) {
    return NextResponse.json({ error: "Missing permission: inbox:view" }, { status: 403 })
  }

  const where: Prisma.ConversationWhereInput = {
    workspaceId: auth.workspace.id,
    unreadCount: { gt: 0 },
    deletedAt: null,
    archivedAt: null,
    blockedAt: null,
  }
  const canViewAllConversations = await hasPermissionForAuth(auth, "inbox:view_all")
  if (!canViewAllConversations) {
    where.OR = [
      { assignedUserId: auth.user.id },
      {
        AND: [
          { assignedUserId: null },
          { channelAccount: { userId: auth.user.id } },
        ],
      },
    ]
  }

  const result = await prisma.conversation.aggregate({
    where,
    _sum: { unreadCount: true },
  })

  return NextResponse.json({
    totalUnread: result._sum.unreadCount ?? 0,
  })
}
