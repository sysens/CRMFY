import { NextResponse } from "next/server"
import { z } from "zod"

import { withAuth } from "@/lib/server/api-handler"
import { conversationErrorResponse, INVALID_CONVERSATION_INPUT } from "@/lib/server/inbox/conversation-error"
import { applyMessageEdit } from "@/lib/server/inbox/message-edit"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { conversationMessageService } from "@/lib/server/services/conversation-message.service"
import { editTelegramMessage } from "@/lib/server/telegram/messaging/sender"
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
      { error: INVALID_CONVERSATION_INPUT, issues: parsed.error.flatten() },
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

    const { text } = parsed.data
    let edited = true
    if (conversation.channelAccount.provider === "telegram") {
      await editTelegramMessage({
        channelAccountId: conversation.channelAccount.id,
        chatId: conversation.externalChatId,
        externalMessageId,
        text,
      })
    } else {
      edited = await editZernioMessage({
        account: conversation.channelAccount,
        conversationId: conversation.externalChatId,
        messageId: externalMessageId,
        text,
      })
    }

    if (edited) {
      await applyMessageEdit({
        workspaceId: auth.workspace.id,
        conversationId: conversation.id,
        messageId: params!.messageId,
        text,
      })
    }

    return NextResponse.json({ success: edited })
  } catch (error) {
    return conversationErrorResponse(error)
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
      await conversationMessageService.softDeleteMessage(params!.messageId)
    }

    return NextResponse.json({ success: deleted })
  } catch (error) {
    return conversationErrorResponse(error)
  }
})
