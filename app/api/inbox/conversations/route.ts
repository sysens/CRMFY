import { NextRequest, NextResponse } from "next/server"

import { withAuth } from "@/lib/server/api-handler"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { conversationService } from "@/lib/server/services/conversation.service"

export const GET = withAuth(async (req, auth) => {
  if (!(await hasResourceActionForAuth(auth, "inbox", "view"))) {
    return NextResponse.json({ error: "Missing permission: inbox:view" }, { status: 403 })
  }

  const url = new URL(req.url)
  const limitRaw = Number(url.searchParams.get("limit") ?? "50")
  const limit =
    Number.isFinite(limitRaw) && limitRaw > 0
      ? Math.min(Math.trunc(limitRaw), 100)
      : 50
  const cursor = url.searchParams.get("cursor") ?? undefined
  const contactId = url.searchParams.get("contactId") ?? undefined
  const dealId = url.searchParams.get("dealId") ?? undefined
  const unreadOnly = url.searchParams.get("unreadOnly") === "true"
  const includeArchived = url.searchParams.get("includeArchived") === "true"
  const includeStatus = url.searchParams.get("includeStatus") !== "false"
  const result = await conversationService.listConversations(auth, {
    limit,
    cursor,
    contactId,
    dealId,
    unreadOnly,
    includeArchived,
    includeStatus,
  })

  return NextResponse.json({
    conversations: result.conversations,
    nextCursor: result.nextCursor,
    availableProviders: result.availableProviders,
    totalCount: result.totalCount,
    unreadConversationCount: result.unreadConversationCount,
  })
})
