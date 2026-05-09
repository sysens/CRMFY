import { NextResponse } from "next/server"
import { z } from "zod"

import { withAuth } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import {
  deleteZernioMessage,
  editZernioMessage,
} from "@/lib/server/zernio-inbox-actions"
import {
  findConversationForZernioAction,
  findExternalMessageId,
} from "@/lib/server/zernio-inbox-route-access"

interface RouteParams {
  id: string
  messageId: string
}

const editSchema = z.object({
  text: z.string().trim().min(1).max(4096),
})

export const PATCH = withAuth<RouteParams>(async (req, auth, params) => {
  if (!(await hasResourceActionForAuth(auth, "inbox", "edit"))) {
    return NextResponse.json({ error: "Missing permission: inbox:edit" }, { status: 403 })
  }

  const parsed = editSchema.safeParse(await req.json().catch(() => null))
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

    const edited = await editZernioMessage({
      account: conversation.channelAccount,
      conversationId: conversation.externalChatId,
      messageId: externalMessageId,
      text: parsed.data.text,
    })

    if (edited) {
      await prisma.message.update({
        where: { id: params!.messageId },
        data: { text: parsed.data.text },
      })
    }

    return NextResponse.json({ success: edited })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Message edit failed"
    return NextResponse.json(
      { error: message },
      { status: message === "Forbidden" ? 403 : message.includes("not found") ? 404 : 400 }
    )
  }
})

export const DELETE = withAuth<RouteParams>(async (_req, auth, params) => {
  if (!(await hasResourceActionForAuth(auth, "inbox", "delete"))) {
    return NextResponse.json({ error: "Missing permission: inbox:delete" }, { status: 403 })
  }

  try {
    const conversation = await findConversationForZernioAction(
      auth,
      params!.id,
      "inbox:delete_all"
    )
    const externalMessageId = await findExternalMessageId(
      auth.workspace.id,
      conversation.id,
      params!.messageId
    )

    const deleted = await deleteZernioMessage({
      account: conversation.channelAccount,
      conversationId: conversation.externalChatId,
      messageId: externalMessageId,
    })

    if (deleted) {
      await prisma.message.update({
        where: { id: params!.messageId },
        data: { deletedAt: new Date() },
      })
    }

    return NextResponse.json({ success: deleted })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Message delete failed"
    return NextResponse.json(
      { error: message },
      { status: message === "Forbidden" ? 403 : message.includes("not found") ? 404 : 400 }
    )
  }
})
