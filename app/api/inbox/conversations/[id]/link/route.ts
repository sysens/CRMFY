import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { withAuth } from "@/lib/server/api-handler"
import { conversationErrorResponse, INVALID_CONVERSATION_INPUT } from "@/lib/server/inbox/conversation-error"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { conversationService } from "@/lib/server/services/conversation.service"

interface RouteParams {
  id: string
}

const linkSchema = z.object({
  contactId: z.string().optional(),
  dealId: z.string().optional(),
})

export const POST = withAuth<RouteParams>(async (req, auth, params) => {
  if (!(await hasResourceActionForAuth(auth, "inbox", "edit"))) {
    return NextResponse.json({ error: "Missing permission: inbox:edit" }, { status: 403 })
  }

  const parsed = linkSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: INVALID_CONVERSATION_INPUT, issues: parsed.error.flatten() }, { status: 400 })
  }

  const { contactId, dealId } = parsed.data
  try {
    const conversation = await conversationService.linkConversation(auth, params!.id, contactId, dealId)
    return NextResponse.json({ conversation })
  } catch (error) {
    return conversationErrorResponse(error)
  }
})
