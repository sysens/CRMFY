import { NextRequest, NextResponse } from "next/server"
import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"

type MessageConversationScope =
  | { assignedUserId: string }
  | {
      AND: [
        { assignedUserId: null },
        { channelAccount: { userId: string } },
      ]
    }

function buildMessageConversationScope(
  userId: string,
  restrictToCurrentUser: boolean,
): { OR: MessageConversationScope[] } | undefined {
  if (!restrictToCurrentUser) {
    return undefined
  }

  return {
    OR: [
      { assignedUserId: userId },
      {
        AND: [
          { assignedUserId: null },
          { channelAccount: { userId } },
        ],
      },
    ],
  }
}

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "inbox", "view"))) {
    return NextResponse.json({ error: "Missing permission: inbox:view" }, { status: 403 })
  }

  const url = new URL(req.url)
  const q = url.searchParams.get("q")
  if (!q || q.length < 3) {
    return NextResponse.json({ messages: [] })
  }

  const canViewAllConversations = await hasPermissionForAuth(auth, "inbox:view_all")
  const restrictToCurrentUser = !canViewAllConversations
  const conversationScope = buildMessageConversationScope(auth.user.id, restrictToCurrentUser)

  const messages = await prisma.message.findMany({
    where: {
      workspaceId: auth.workspace.id,
      deletedAt: null,
      ...(conversationScope ? { conversation: conversationScope } : {}),
      text: {
        search: q.split(' ').join(' & '), // Basic tsquery format
      },
    },
    include: {
      conversation: {
        include: {
          contact: true,
          channelAccount: true,
        }
      }
    },
    orderBy: {
      createdAt: 'desc',
    },
    take: 50,
  })

  // Fallback for non-TS search if result is empty and query is short or has special chars
  if (messages.length === 0) {
    const fallback = await prisma.message.findMany({
      where: {
        workspaceId: auth.workspace.id,
        deletedAt: null,
        ...(conversationScope ? { conversation: conversationScope } : {}),
        text: { contains: q, mode: 'insensitive' },
      },
      include: {
        conversation: {
          include: {
            contact: true,
            channelAccount: true,
          }
        }
      },
      orderBy: {
        createdAt: 'desc',
      },
      take: 50,
    })
    return NextResponse.json({ messages: fallback })
  }

  return NextResponse.json({ messages })
}
