import { prisma } from "@/lib/server/db"
import { InternalMessageFilters, InternalMessageCreateInput, MentionNotificationData } from "./internal-message.types"

const authorSelect = {
  id: true,
  name: true,
  avatarUrl: true,
}

export async function findInternalMessages(filters: InternalMessageFilters) {
  const { workspaceId, contactId, dealId } = filters

  return prisma.internalMessage.findMany({
    where: { 
      workspaceId,
      ...(contactId && { contactId }),
      ...(dealId && { dealId }),
    },
    include: { author: { select: authorSelect } },
    orderBy: { createdAt: "asc" },
  })
}

export async function findInternalMessageById(id: string, workspaceId: string) {
  return prisma.internalMessage.findFirst({
    where: { id, workspaceId },
    include: { author: { select: authorSelect } },
  })
}

export async function createInternalMessage(data: InternalMessageCreateInput) {
  return prisma.internalMessage.create({
    data: {
      workspaceId: data.workspaceId,
      authorId: data.authorId,
      body: data.body,
      mentions: data.mentions || [],
      contactId: data.contactId,
      dealId: data.dealId,
    },
    include: { 
      author: { select: authorSelect },
      contact: { select: { name: true } },
      deal: { select: { title: true } },
    },
  })
}

export async function deleteInternalMessage(id: string, workspaceId: string) {
  return prisma.internalMessage.delete({
    where: { id, workspaceId },
  })
}

export async function findMentionedUsers(workspaceId: string, userIds: string[]) {
  return prisma.user.findMany({
    where: {
      id: { in: userIds },
      memberships: { some: { workspaceId } },
    },
    select: { id: true },
  })
}

export async function createMentionNotifications(data: MentionNotificationData) {
  const { workspaceId, mentionedUserIds, authorId, authorName, entityType, entityId, entityName } = data
  
  const notifications = mentionedUserIds
    .filter(userId => userId !== authorId)
    .map(userId => ({
      workspaceId,
      userId,
      type: "mention",
      title: "Sizni belgilashdi",
      body: `${authorName || 'Foydalanuvchi'} sizni "${entityName || entityType}" ${entityType === 'contact' ? 'kontakti' : 'bitimi'} izohida belgiladi`,
      link: `/${entityType === 'contact' ? 'contacts' : 'deals'}?id=${entityId}`,
    }))

  if (notifications.length > 0) {
    await prisma.notification.createMany({
      data: notifications,
      skipDuplicates: true,
    })
  }

  return notifications.length
}
