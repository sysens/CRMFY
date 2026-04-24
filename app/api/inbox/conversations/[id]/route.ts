import { NextRequest, NextResponse } from "next/server"

import { withAuth } from "@/lib/server/api-handler"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { conversationService } from "@/lib/server/services/conversation.service"

interface RouteParams {
  id: string
}

export const GET = withAuth<RouteParams>(async (req, auth, params) => {
  if (!(await hasResourceActionForAuth(auth, "inbox", "view"))) {
    return NextResponse.json({ error: "Missing permission: inbox:view" }, { status: 403 })
  }

  try {
    const conversation = await conversationService.getConversation(auth, params!.id)
    return NextResponse.json({ conversation })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Not found"
    return NextResponse.json({ error: message === "Conversation not found" ? "Not found" : message }, { status: message === "Forbidden" ? 403 : 404 })
  }
})

export const PATCH = withAuth<RouteParams>(async (req, auth, params) => {
  if (!(await hasResourceActionForAuth(auth, "inbox", "edit"))) {
    return NextResponse.json({ error: "Missing permission: inbox:edit" }, { status: 403 })
  }

  let body: { action?: string }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
  }
  
  const { action } = body
  const validActions = ['archive', 'unarchive', 'block', 'unblock']
  if (!action || !validActions.includes(action)) {
    return NextResponse.json({ error: "Invalid action" }, { status: 400 })
  }

  try {
    await conversationService.updateConversationState(auth, params!.id, action as "archive" | "unarchive" | "block" | "unblock")
    return NextResponse.json({ success: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Not found"
    return NextResponse.json({ error: message === "Conversation not found" ? "Not found" : message }, { status: message === "Forbidden" ? 403 : 404 })
  }
})

export const DELETE = withAuth<RouteParams>(async (req, auth, params) => {
  if (!(await hasResourceActionForAuth(auth, "inbox", "delete"))) {
    return NextResponse.json({ error: "Missing permission: inbox:delete" }, { status: 403 })
  }

  try {
    await conversationService.deleteConversation(auth, params!.id)
    return NextResponse.json({ success: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Not found"
    return NextResponse.json({ error: message === "Conversation not found" ? "Not found" : message }, { status: message === "Forbidden" ? 403 : 404 })
  }
})
