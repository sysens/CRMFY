import type { AuthenticatedContext } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"
import { hasPermissionForAuth } from "@/lib/server/permissions"

export async function findConversationForZernioAction(
  auth: AuthenticatedContext,
  conversationId: string,
  permission: "inbox:view_all" | "inbox:create_all" | "inbox:edit_all" | "inbox:delete_all"
) {
  const conversation = await prisma.conversation.findFirst({
    where: { id: conversationId, workspaceId: auth.workspace.id, deletedAt: null },
    select: {
      id: true,
      externalChatId: true,
      assignedUserId: true,
      channelAccount: {
        select: {
          id: true,
          userId: true,
          provider: true,
          externalId: true,
          accessTokenEncrypted: true,
          credentials: true,
        },
      },
    },
  })

  if (!conversation) {
    throw new Error("Conversation not found")
  }

  const hasAllPermission = await hasPermissionForAuth(auth, permission)
  const isAssignedToCurrentUser = conversation.assignedUserId === auth.user.id
  const isOwnUnassigned =
    !conversation.assignedUserId && conversation.channelAccount?.userId === auth.user.id

  if (!hasAllPermission && !isAssignedToCurrentUser && !isOwnUnassigned) {
    throw new Error("Forbidden")
  }

  return conversation
}

export async function findExternalMessageId(
  workspaceId: string,
  conversationId: string,
  messageId: string
): Promise<string> {
  const message = await prisma.message.findFirst({
    where: { id: messageId, workspaceId, conversationId, deletedAt: null },
    select: { externalMessageId: true },
  })

  if (!message?.externalMessageId) {
    throw new Error("Message external ID not found")
  }

  return message.externalMessageId
}
