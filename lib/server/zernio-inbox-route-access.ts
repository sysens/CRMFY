import type { AuthenticatedContext } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"
import { assertConversationAccess } from "@/lib/server/services/conversation-access"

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
    throw new Error("Conversation not found")
  }

  // Ro'yxat/detail bilan bir xil yagona kirish qoidasi.
  await assertConversationAccess(auth, conversation, permission)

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

  // Albomning qo'shimcha fayli "<xabar ID>#<tartib>" bilan saqlanadi, Zernio esa faqat xabarni biladi.
  return message.externalMessageId.replace(/#\d+$/, "")
}
