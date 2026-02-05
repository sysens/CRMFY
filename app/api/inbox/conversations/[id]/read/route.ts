import { NextRequest, NextResponse } from "next/server"
import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { isAgent } from "@/lib/server/tenant"
import { markTelegramChatRead } from "@/lib/server/telegram/messaging/sender"
import { broadcastConversationUpdated } from "@/lib/server/realtime"

type RouteParams = { params: Promise<{ id: string }> }

export async function POST(req: NextRequest, { params }: RouteParams) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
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

  if (isAgent(auth) && conversation.assignedUserId && conversation.assignedUserId !== auth.user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  if (!conversation.channelAccount || conversation.channelAccount.provider !== "telegram") {
    return NextResponse.json({ error: "Only telegram conversations can be marked as read externally" }, { status: 400 })
  }

  try {
    // CRM ichida unreadCount ni nolga tushiramiz
    await prisma.conversation.update({
      where: { id: conversation.id },
      data: { unreadCount: 0 },
    })

    // Boshqa klientlarga ham yangilanishni yuboramiz
    await broadcastConversationUpdated(workspaceId, conversation.id, {
      unreadCount: 0,
    })

    // Telegram servisiga chatni o'qilgan deb belgilash signalini yuboramiz
    await markTelegramChatRead(conversation.channelAccount.id, conversation.externalChatId, workspaceId)

    return NextResponse.json({ success: true })
  } catch (error) {
    return NextResponse.json(
      { error: "Failed to mark conversation as read" },
      { status: 500 }
    )
  }
}

