import { invalidateConversationsCache } from "@/lib/server/cache/workspace-cache"
import { prisma } from "@/lib/server/db"
import { broadcastConversationUpdated } from "@/lib/server/realtime"

/** Stores the new text of a message and shows it in every open chat. */
export async function applyMessageEdit(input: {
  workspaceId: string
  conversationId: string
  messageId: string
  text: string
}): Promise<void> {
  const { workspaceId, conversationId, messageId, text } = input
  await prisma.message.update({ where: { id: messageId }, data: { text }, select: { id: true } })
  await invalidateConversationsCache(workspaceId)
  await broadcastConversationUpdated(workspaceId, conversationId, { editedMessages: [{ id: messageId, text }] })
}
