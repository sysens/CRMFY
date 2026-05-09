import { NextResponse } from "next/server"

import { withAuth } from "@/lib/server/api-handler"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { sendZernioTyping } from "@/lib/server/zernio-inbox-actions"
import { findConversationForZernioAction } from "@/lib/server/zernio-inbox-route-access"

interface RouteParams {
  id: string
}

export const POST = withAuth<RouteParams>(async (_req, auth, params) => {
  if (!(await hasResourceActionForAuth(auth, "inbox", "create"))) {
    return NextResponse.json({ error: "Missing permission: inbox:create" }, { status: 403 })
  }

  try {
    const conversation = await findConversationForZernioAction(
      auth,
      params!.id,
      "inbox:create_all"
    )
    const sent = await sendZernioTyping({
      account: conversation.channelAccount,
      conversationId: conversation.externalChatId,
    })
    return NextResponse.json({ success: sent })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Typing indicator failed"
    return NextResponse.json(
      { error: message },
      { status: message === "Forbidden" ? 403 : message === "Conversation not found" ? 404 : 400 }
    )
  }
})
