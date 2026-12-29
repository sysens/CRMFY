import type { Prisma } from "@prisma/client"

/**
 * Suhbatga kirish qoidalari — YAGONA manba.
 *
 * Bu modul hech qanday server bog'liqlikka ega emas (DB/permissions import qilinmaydi),
 * shuning uchun uni cache qatlami, realtime fan-out va servislar xavfsiz import qila oladi.
 *
 * Qoida (`inbox:*_all` ruxsati bo'lmagan foydalanuvchi uchun):
 * - har ikki rejimda: suhbat foydalanuvchiga biriktirilgan bo'lsa (assignedUserId);
 * - `per_user` rejimi: biriktirilmagan suhbat — kanal akkaunti egasi yoki
 *   ChannelAccountMember a'zosi uchun ko'rinadi;
 * - `centralized` rejimi: lid yoki kontakt egasi (akkaunt egasi orqali kirish yo'q,
 *   chunki centralized rejimda akkaunt egasi odatda admin bo'ladi).
 */

export type InboxRoutingMode = "per_user" | "centralized"

export interface ConversationAccessRecord {
  assignedUserId: string | null
  channelAccount?: {
    userId: string | null
    members?: ReadonlyArray<{ userId: string }> | null
  } | null
  lead?: { ownerId: string | null } | null
  contact?: { ownerId: string | null } | null
}

export function normalizeInboxRoutingMode(value: unknown): InboxRoutingMode {
  return value === "centralized" ? "centralized" : "per_user"
}

export function isConversationInUserScope(
  conversation: ConversationAccessRecord,
  userId: string,
  inboxRoutingMode: InboxRoutingMode
): boolean {
  if (!userId) return false
  if (conversation.assignedUserId === userId) return true

  if (inboxRoutingMode === "centralized") {
    return conversation.lead?.ownerId === userId || conversation.contact?.ownerId === userId
  }

  if (conversation.assignedUserId) return false

  const account = conversation.channelAccount
  if (!account) return false
  if (account.userId === userId) return true
  return account.members?.some((member) => member.userId === userId) ?? false
}

/**
 * Suhbatni (realtime orqali) bevosita ko'rishi mumkin bo'lgan foydalanuvchilar —
 * `isConversationInUserScope` bilan bir xil qoida, teskari yo'nalishda.
 * `inbox:view_all` egalari bu ro'yxatga kirmaydi (ular workspace kanalidan oladi).
 */
export function collectConversationAudience(
  conversation: ConversationAccessRecord,
  inboxRoutingMode: InboxRoutingMode
): string[] {
  const audience = new Set<string>()
  if (conversation.assignedUserId) audience.add(conversation.assignedUserId)

  if (inboxRoutingMode === "centralized") {
    if (conversation.lead?.ownerId) audience.add(conversation.lead.ownerId)
    if (conversation.contact?.ownerId) audience.add(conversation.contact.ownerId)
    return Array.from(audience)
  }

  if (!conversation.assignedUserId && conversation.channelAccount) {
    if (conversation.channelAccount.userId) audience.add(conversation.channelAccount.userId)
    for (const member of conversation.channelAccount.members ?? []) {
      if (member.userId) audience.add(member.userId)
    }
  }

  return Array.from(audience)
}

/** `isConversationInUserScope` ning Prisma `where` ekvivalenti (ro'yxat, sanoq, qidiruv uchun). */
export function buildConversationScopeWhere(input: {
  workspaceId: string
  userId: string
  inboxRoutingMode: InboxRoutingMode
}): Prisma.ConversationWhereInput {
  const { workspaceId, userId, inboxRoutingMode } = input

  if (inboxRoutingMode === "centralized") {
    return {
      OR: [
        { assignedUserId: userId },
        { lead: { ownerId: userId } },
        { contact: { ownerId: userId } },
      ],
    }
  }

  return {
    OR: [
      { assignedUserId: userId },
      {
        AND: [
          { assignedUserId: null },
          {
            channelAccount: {
              OR: [
                { userId },
                {
                  members: {
                    some: {
                      workspaceId,
                      userId,
                    },
                  },
                },
              ],
            },
          },
        ],
      },
    ],
  }
}
