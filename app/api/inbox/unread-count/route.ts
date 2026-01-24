import { NextRequest, NextResponse } from "next/server"
import { Prisma } from "@prisma/client"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { isAgent } from "@/lib/server/tenant"

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const where: Prisma.ConversationWhereInput = {
    workspaceId: auth.workspace.id,
    unreadCount: { gt: 0 },
  }
  if (isAgent(auth)) {
    where.assignedUserId = auth.user.id
  }

  const result = await prisma.conversation.aggregate({
    where,
    _sum: { unreadCount: true },
  })

  return NextResponse.json({
    totalUnread: result._sum.unreadCount ?? 0,
  })
}
