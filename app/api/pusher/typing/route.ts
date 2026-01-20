import { NextRequest, NextResponse } from "next/server"
import { getAuth } from "@/lib/server/auth"
import { broadcastTypingIndicator } from "@/lib/server/pusher"

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { workspaceId, conversationId, isTyping } = await req.json()

  if (!workspaceId || !conversationId || typeof isTyping !== "boolean") {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 })
  }

  await broadcastTypingIndicator(workspaceId, {
    userId: auth.user.id,
    conversationId,
    isTyping,
  })

  return NextResponse.json({ success: true })
}
