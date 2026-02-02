import { NextRequest, NextResponse } from "next/server"

import { getAuth } from "@/lib/server/auth"
import { getCachedConversations } from "@/lib/server/cache/workspace-cache"
import { getTelegramUserStatus } from "@/lib/server/telegram/contact-status"
import { isAgent } from "@/lib/server/tenant"

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const url = new URL(req.url)
  const limit = Math.min(parseInt(url.searchParams.get("limit") ?? "50", 10), 100)
  const cursor = url.searchParams.get("cursor") ?? undefined
  const contactId = url.searchParams.get("contactId") ?? undefined
  const dealId = url.searchParams.get("dealId") ?? undefined
  const unreadOnly = url.searchParams.get("unreadOnly") === "true"
  const workspaceId = auth.workspace.id

  const isUserAgent = auth.membership && isAgent(auth)

  const { conversations, nextCursor } = await getCachedConversations(
    workspaceId,
    {
      contactId,
      dealId,
      unreadOnly,
      userId: isUserAgent ? auth.user.id : undefined,
      isAgent: isUserAgent ?? undefined,
    },
    cursor,
    limit
  )

  const withStatus = await Promise.all(
    conversations.map(async (c) => {
      let contactStatus: { isOnline: boolean; lastSeenAt?: string } | null = null
      if (c.channelAccount?.provider === "telegram" && c.channelAccount?.id) {
        contactStatus = await getTelegramUserStatus(
          workspaceId,
          c.channelAccount.id,
          c.externalChatId
        )
      }
      return {
        id: c.id,
        externalChatId: c.externalChatId,
        unreadCount: c.unreadCount,
        lastMessageAt: c.lastMessageAt,
        contact: c.contact,
        deal: c.deal,
        channel: c.channelAccount,
        lastMessage: c.messages[0] ?? null,
        contactStatus: contactStatus ?? undefined,
      }
    })
  )

  return NextResponse.json({
    conversations: withStatus,
    nextCursor,
  })
}