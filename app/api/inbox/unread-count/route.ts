import { NextRequest, NextResponse } from "next/server"

import { withAuth } from "@/lib/server/api-handler"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { conversationService } from "@/lib/server/services/conversation.service"

export const GET = withAuth(async (req, auth) => {
  if (!(await hasResourceActionForAuth(auth, "inbox", "view"))) {
    return NextResponse.json({ error: "Missing permission: inbox:view" }, { status: 403 })
  }

  const totalUnread = await conversationService.getUnreadCount(auth)
  return NextResponse.json({
    totalUnread,
  })
})
