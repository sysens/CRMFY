import { NextRequest, NextResponse } from "next/server"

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

  const canViewAllConversations = await hasPermissionForAuth(auth, "inbox:view_all")

  const where = {
    workspaceId: auth.workspace.id,
    unreadCount: { gt: 0 },
    deletedAt: null,
    archivedAt: null,
    blockedAt: null,
    ...(!canViewAllConversations
      ? {
          OR: [
            { assignedUserId: auth.user.id },
            {
              AND: [
                { assignedUserId: null },
                {
                  channelAccount: {
                    OR: [
                      { userId: auth.user.id },
                      {
                        members: {
                          some: {
                            workspaceId: auth.workspace.id,
                            userId: auth.user.id,
                          },
                        },
                      },
                    ],
                  },
                },
              ],
            },
          ],
        }
      : {}),
  }

  const totalUnread = await prisma.conversation.count({
    where,
  })

  return NextResponse.json({
    totalUnread,
  })
}
