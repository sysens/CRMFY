import { NextResponse } from "next/server"

import { withAuth } from "@/lib/server/api-handler"
import { conversationErrorResponse } from "@/lib/server/inbox/conversation-error"
import { logger } from "@/lib/server/logger"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { conversationMessageService } from "@/lib/server/services/conversation-message.service"

interface RouteParams {
  id: string
  messageId: string
}

export const POST = withAuth<RouteParams>(async (_req, auth, params) => {
  if (!(await hasResourceActionForAuth(auth, "inbox", "create"))) {
    return NextResponse.json({ error: "Missing permission: inbox:create" }, { status: 403 })
  }

  try {
    const queued = await conversationMessageService.resendMessage(auth, params!.id, params!.messageId)
    if (!queued) {
      return NextResponse.json(
        { error: "Faqat yuborilmagan xabarni qayta yuborish mumkin" },
        { status: 409 }
      )
    }
    return NextResponse.json({ success: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : ""
    if (message === "Forbidden" || message === "Conversation not found") {
      return conversationErrorResponse(error)
    }
    logger.error({ err: error, messageId: params!.messageId }, "[inbox/messages] resend failed")
    return NextResponse.json(
      { error: "Xabarni navbatga qo'yib bo'lmadi. Birozdan keyin qayta urinib ko'ring." },
      { status: 503 }
    )
  }
})
