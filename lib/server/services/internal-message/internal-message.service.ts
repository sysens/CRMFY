import * as repo from "./internal-message.repository"
import { InternalMessageFilters, InternalMessageCreateInput } from "./internal-message.types"
import { logger } from "@/lib/server/logger"

export class InternalMessageService {
  async list(filters: InternalMessageFilters) {
    return repo.findInternalMessages(filters)
  }

  async getById(id: string, workspaceId: string) {
    return repo.findInternalMessageById(id, workspaceId)
  }

  async create(data: InternalMessageCreateInput, authorName: string | null) {
    const message = await repo.createInternalMessage(data)

    if (data.mentions && data.mentions.length > 0) {
      const mentionedUsers = await repo.findMentionedUsers(data.workspaceId, data.mentions)
      const validUserIds = mentionedUsers.map((user: (typeof mentionedUsers)[number]) => user.id)

      if (validUserIds.length > 0) {
        const entityType = data.contactId ? "contact" : "deal"
        const entityId = data.contactId || data.dealId || ""
        const entityName = (data.contactId
          ? message.contact?.name
          : message.deal?.title) ?? null

        await repo.createMentionNotifications({
          workspaceId: data.workspaceId,
          mentionedUserIds: validUserIds,
          authorId: data.authorId,
          authorName,
          entityType,
          entityId,
          entityName,
        })
      }
    }

    logger.info({
      type: "business_event",
      event: "internal_message_created",
      messageId: message.id,
      workspaceId: data.workspaceId,
      mentionCount: data.mentions?.length || 0,
    })

    return message
  }

  async delete(id: string, workspaceId: string) {
    await repo.deleteInternalMessage(id, workspaceId)

    logger.info({
      type: "business_event",
      event: "internal_message_deleted",
      messageId: id,
      workspaceId,
    })
  }
}

export const internalMessageService = new InternalMessageService()
