import { NextResponse } from "next/server"
import { z } from "zod"

import { withAuth } from "@/lib/server/api-handler"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import {
  addZernioReaction,
  removeZernioReaction,
} from "@/lib/server/zernio-inbox-actions"
import {
  findConversationForZernioAction,
  findExternalMessageId,
} from "@/lib/server/zernio-inbox-route-access"

interface RouteParams {
  id: string
  messageId: string
}

const reactionSchema = z.object({
  emoji: z.string().trim().min(1).max(16),
})

export const POST = withAuth<RouteParams>(async (req, auth, params) => {
  if (!(await hasResourceActionForAuth(auth, "inbox", "edit"))) {
    return NextResponse.json({ error: "Missing permission: inbox:edit" }, { status: 403 })
  }

  const parsed = reactionSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid body", issues: parsed.error.flatten() },
      { status: 400 }
    )
  }

  try {
    const conversation = await findConversationForZernioAction(
      auth,
      params!.id,
      "inbox:edit_all"
    )
    const externalMessageId = await findExternalMessageId(
      auth.workspace.id,
      conversation.id,
      params!.messageId
    )
    const success = await addZernioReaction({
      account: conversation.channelAccount,
      conversationId: conversation.externalChatId,
      messageId: externalMessageId,
      emoji: parsed.data.emoji,
    })

    return NextResponse.json({ success })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Reaction failed"
    return NextResponse.json(
      { error: message },
      { status: message === "Forbidden" ? 403 : message.includes("not found") ? 404 : 400 }
    )
  }
})

export const DELETE = withAuth<RouteParams>(async (_req, auth, params) => {
  if (!(await hasResourceActionForAuth(auth, "inbox", "edit"))) {
    return NextResponse.json({ error: "Missing permission: inbox:edit" }, { status: 403 })
  }

  try {
    const conversation = await findConversationForZernioAction(
      auth,
      params!.id,
      "inbox:edit_all"
    )
    const externalMessageId = await findExternalMessageId(
      auth.workspace.id,
      conversation.id,
      params!.messageId
    )
    const success = await removeZernioReaction({
      account: conversation.channelAccount,
      conversationId: conversation.externalChatId,
      messageId: externalMessageId,
    })

    return NextResponse.json({ success })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Reaction remove failed"
    return NextResponse.json(
      { error: message },
      { status: message === "Forbidden" ? 403 : message.includes("not found") ? 404 : 400 }
    )
  }
})
