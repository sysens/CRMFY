import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { prisma } from "@/lib/server/db"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { broadcastTypingIndicator } from "@/lib/server/pusher"
import { canAccessConversation } from "@/lib/server/services/conversation-access"

const typingSchema = z.object({
  conversationId: z.string().min(1).max(120),
  isTyping: z.boolean(),
})

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!auth.membership) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }
  if (!(await hasResourceActionForAuth(auth, "inbox", "view"))) {
    return NextResponse.json({ error: "Missing permission: inbox:view" }, { status: 403 })
  }

  const parsed = typingSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 })
  }
  const { conversationId, isTyping } = parsed.data

  // Faqat foydalanuvchi kira oladigan suhbat uchun typing yuboriladi.
  const conversation = await prisma.conversation.findFirst({
    where: { id: conversationId, workspaceId: auth.workspace.id, deletedAt: null },
    select: {
      assignedUserId: true,
      channelAccount: {
        select: {
          userId: true,
          members: {
            where: { workspaceId: auth.workspace.id },
            select: { userId: true },
          },
        },
      },
      lead: { select: { ownerId: true } },
      contact: { select: { ownerId: true } },
    },
  })
  if (!conversation) {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }
  if (!(await canAccessConversation(auth, conversation, "inbox:view_all"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  await broadcastTypingIndicator(auth.workspace.id, {
    userId: auth.user.id,
    conversationId,
    isTyping,
  })

  return NextResponse.json({ success: true })
}
