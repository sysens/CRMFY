import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { withAuth } from "@/lib/server/api-handler"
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
      { error: "Invalid body", issues: parsedBody.error.flatten() },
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
    const message = error instanceof Error ? error.message : "Failed to mark conversation as read"
    return NextResponse.json(
      { error: message },
      { status: message === "Forbidden" ? 403 : message === "Conversation not found" ? 404 : 500 }
    )
  }
})
