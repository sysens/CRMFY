import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { withAuth } from "@/lib/server/api-handler"
import { conversationErrorResponse, INVALID_CONVERSATION_INPUT } from "@/lib/server/inbox/conversation-error"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { conversationService } from "@/lib/server/services/conversation.service"

interface RouteParams {
  id: string
}

const markReadSchema = z.object({
  lastMessageAt: z.string().datetime().nullable().optional(),
})

export const POST = withAuth<RouteParams>(async (req, auth, params) => {
  if (!(await hasResourceActionForAuth(auth, "inbox", "edit"))) {
    return NextResponse.json({ error: "Missing permission: inbox:edit" }, { status: 403 })
  }

  const parsedBody = markReadSchema.safeParse(await req.json().catch(() => ({})))
  if (!parsedBody.success) {
    return NextResponse.json(
      { error: INVALID_CONVERSATION_INPUT, issues: parsedBody.error.flatten() },
      { status: 400 }
    )
  }

  try {
    const result = await conversationService.markRead(auth, params!.id, parsedBody.data.lastMessageAt ?? null)
    return NextResponse.json({
      success: true,
      provider: result.provider,
      readApplied: result.readApplied,
      unreadCount: result.unreadCount,
    })
  } catch (error) {
    return conversationErrorResponse(error, 500)
  }
})
