import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { getZernioInboxPlatform } from "@/lib/server/zernio-inbox-config"
import { NOT_PHOTO_OR_VIDEO } from "@/lib/shared/chat-media"
import { Provider } from "@/lib/shared/prisma-enums"
import type { Prisma } from "@prisma/client"

type ConversationDbClient = TransactionClient | typeof prisma
type InboxRoutingMode = "per_user" | "centralized"

export const messageSelect = {
  id: true,
  direction: true,
  text: true,
  mediaUrl: true,
  mediaType: true,
  mediaGroupId: true,
  status: true,
  failureReason: true,
  createdAt: true,
  externalMessageId: true,
  callType: true,
  callDurationSeconds: true,
} as const

export async function findWorkspaceInboxRoutingMode(
  workspaceId: string
): Promise<InboxRoutingMode> {
  const row = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: { inboxRoutingMode: true },
  })

  return (row?.inboxRoutingMode as InboxRoutingMode | null) ?? "per_user"
}

export async function findAvailableConversationProviders(where: Prisma.ConversationWhereInput): Promise<string[]> {
  // `findMany({ distinct })` Prisma'da xotirada (in-memory) distinct qiladi — barcha
  // suhbat qatorlari yuklanardi. GROUP BY esa distinct'ni DB tomonida bajaradi.
  const accountGroups = await prisma.conversation.groupBy({
    by: ["channelAccountId"],
    where,
  })

  const channelAccountIds = accountGroups
    .map((group) => group.channelAccountId)
    .filter((value): value is string => typeof value === "string" && value.length > 0)
  if (channelAccountIds.length === 0) {
    return []
  }

  const accounts = await prisma.channelAccount.findMany({
    where: { id: { in: channelAccountIds } },
    select: { provider: true },
  })

  const providers = new Set<string>()
  for (const account of accounts) {
    const provider = account.provider?.trim().toLowerCase()
    if (provider) {
      providers.add(provider)
    }
  }

  return Array.from(providers).sort((left, right) => left.localeCompare(right))
}

export async function countConversationTotals(where: Prisma.ConversationWhereInput): Promise<{
  totalCount: number
  unreadConversationCount: number
}> {
  const [totalCount, unreadConversationCount] = await Promise.all([
    prisma.conversation.count({ where }),
    prisma.conversation.count({
      where: {
        ...where,
        unreadCount: { gt: 0 },
      },
    }),
  ])

  return { totalCount, unreadConversationCount }
}

export async function findConversationDetail(workspaceId: string, id: string) {
  return prisma.conversation.findFirst({
    where: { id, workspaceId, deletedAt: null },
    select: {
      id: true,
      externalChatId: true,
      unreadCount: true,
      lastMessageAt: true,
      assignedUserId: true,
      archivedAt: true,
      blockedAt: true,
      channelAccount: {
        select: {
          id: true,
          name: true,
          provider: true,
          userId: true,
          members: {
            where: { workspaceId },
            select: { userId: true },
          },
        },
      },
      contact: {
        select: {
          id: true,
          name: true,
          phone: true,
          email: true,
          avatarUrl: true,
          ownerId: true,
        },
      },
      lead: { select: { id: true, title: true, ownerId: true, status: true, deletedAt: true } },
      deal: { select: { id: true, title: true, stageId: true, ownerId: true, deletedAt: true } },
    },
  })
}

export async function findConversationPermissionRecord(workspaceId: string, id: string) {
  return prisma.conversation.findFirst({
    where: { id, workspaceId, deletedAt: null },
    select: {
      id: true,
      externalChatId: true,
      unreadCount: true,
      lastMessageAt: true,
      firstResponseAt: true,
      assignedUserId: true,
      contactId: true,
      leadId: true,
      dealId: true,
      orgUnitId: true,
      channelAccount: {
        select: {
          id: true,
          userId: true,
          provider: true,
          name: true,
          externalId: true,
          accessTokenEncrypted: true,
          credentials: true,
          members: {
            where: { workspaceId },
            select: { userId: true },
          },
        },
      },
      contact: { select: { ownerId: true, phone: true, email: true } },
      lead: { select: { ownerId: true } },
    },
  })
}

export async function updateConversationStateRecord(
  id: string,
  data: { archivedAt?: Date | null; blockedAt?: Date | null }
) {
  return prisma.conversation.update({
    where: { id },
    data,
    select: {
      id: true,
      archivedAt: true,
      blockedAt: true,
      unreadCount: true,
    },
  })
}

export async function deleteConversationCascade(workspaceId: string, id: string) {
  const deletedAt = new Date()
  await prisma.$transaction([
    prisma.message.updateMany({
      where: { conversationId: id, workspaceId, deletedAt: null },
      data: { deletedAt },
    }),
    // Xabarlar ham o'chadi: chat yangi xabar bilan qaytsa, faqat yangisi o'qilmagan bo'ladi
    prisma.conversation.updateMany({
      where: { id, workspaceId, deletedAt: null },
      data: { deletedAt, unreadCount: 0 },
    }),
  ])
}

export async function findContactAccessRecord(workspaceId: string, contactId: string) {
  return prisma.contact.findFirst({
    where: { id: contactId, workspaceId, deletedAt: null },
    select: { id: true, ownerId: true },
  })
}

export async function findDealAccessRecord(workspaceId: string, dealId: string) {
  return prisma.deal.findFirst({
    where: { id: dealId, workspaceId, deletedAt: null },
    select: { id: true, ownerId: true },
  })
}

export async function findWorkspaceMemberOrgScope(workspaceId: string, userId: string) {
  return prisma.workspaceMember.findUnique({
    where: {
      workspaceId_userId: {
        workspaceId,
        userId,
      },
    },
    select: {
      orgUnitId: true,
      branchId: true,
      departmentId: true,
    },
  })
}

interface LinkedChat {
  id: string
  contactId: string | null
  externalChatId: string
  channelAccount: { provider: Provider }
}

/**
 * Kiruvchi xabar kontaktni kanal identity'si bo'yicha topadi. Xodim boshqa kontaktni tanlasa, identity ham
 * o'sha kontaktga o'tadi, aks holda keyingi xabar chatni avvalgisiga qaytaradi. Shu mijozning boshqa
 * hisoblardagi chatlari ham birga o'tadi.
 */
async function moveChatIdentity(
  tx: TransactionClient,
  workspaceId: string,
  chat: LinkedChat,
  contactId: string
): Promise<void> {
  const { externalChatId } = chat
  const { provider } = chat.channelAccount
  const identities = { workspaceId, provider }
  const chats = { workspaceId, channelAccount: { provider } }

  if (!getZernioInboxPlatform(provider)) {
    await tx.contactIdentity.upsert({
      where: { workspaceId_provider_externalId: { ...identities, externalId: externalChatId } },
      update: { contactId },
      create: { ...identities, externalId: externalChatId, contactId },
    })
    await tx.conversation.updateMany({ where: { ...chats, externalChatId }, data: { contactId } })
    return
  }

  // Instagram, Facebook va TikTok'da chat ID'si odatda mijoz ID'si emas: identity avvalgi kontakt orqali topiladi.
  await tx.contactIdentity.updateMany({
    where: { ...identities, externalId: externalChatId },
    data: { contactId },
  })
  if (!chat.contactId || chat.contactId === contactId) return
  const previous = { contactId: chat.contactId }
  const identityCount = await tx.contactIdentity.count({ where: { ...identities, ...previous } })
  const previousChats = await tx.conversation.findMany({
    where: { ...chats, ...previous },
    select: { channelAccountId: true },
  })
  // Bitta hisobdagi ikkita chat ikki xil odamniki: identity qaysi biriniki ekani noma'lum, faqat shu chat bog'lanadi.
  const isOnePerson = new Set(previousChats.map((item) => item.channelAccountId)).size === previousChats.length
  if (identityCount !== 1 || !isOnePerson) return
  await tx.contactIdentity.updateMany({ where: { ...identities, ...previous }, data: { contactId } })
  await tx.conversation.updateMany({ where: { ...chats, ...previous }, data: { contactId } })
}

export async function updateConversationLinks(
  workspaceId: string,
  chat: LinkedChat,
  input: { contactId?: string; dealId?: string }
) {
  const { contactId, dealId } = input
  const updated = await prisma.$transaction(async (tx: TransactionClient) => {
    if (contactId) await moveChatIdentity(tx, workspaceId, chat, contactId)
    return tx.conversation.update({
      where: { id: chat.id },
      data: {
        ...(contactId !== undefined ? { contactId } : {}),
        ...(dealId !== undefined ? { dealId } : {}),
      },
      include: {
        contact: { select: { id: true, name: true } },
        deal: { select: { id: true, title: true } },
      },
    })
  })

  return {
    id: updated.id,
    contact: updated.contact,
    deal: updated.deal,
  }
}

/**
 * Suhbatni `requestedCutoff` gacha o'qilgan deb belgilaydi.
 *
 * Avval server `lastMessageAt` mijoz cutoff'idan yangi bo'lsa hech narsa qilinmasdi
 * (no-op) — natijada ochiq chatdagi unread soni server tomonda o'sib boraverardi.
 * Endi unreadCount cutoff'dan KEYIN kelgan kiruvchi xabarlar soniga qayta hisoblanadi.
 */
export async function updateConversationUnreadState(
  conversationId: string,
  workspaceId: string,
  requestedCutoff: Date | null
): Promise<{ count: number; unreadCount: number }> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const current = await prisma.conversation.findFirst({
      where: { id: conversationId, workspaceId },
      select: { unreadCount: true, lastMessageAt: true },
    })
    if (!current) {
      return { count: 0, unreadCount: 0 }
    }
    if (current.unreadCount <= 0) {
      return { count: 0, unreadCount: 0 }
    }

    const hasNewerMessages =
      requestedCutoff !== null &&
      current.lastMessageAt !== null &&
      current.lastMessageAt.getTime() > requestedCutoff.getTime()

    const nextUnreadCount = hasNewerMessages
      ? await prisma.message.count({
          where: {
            workspaceId,
            conversationId,
            direction: "in",
            deletedAt: null,
            createdAt: { gt: requestedCutoff as Date },
          },
        })
      : 0

    if (nextUnreadCount >= current.unreadCount) {
      return { count: 0, unreadCount: current.unreadCount }
    }

    // Optimistik himoya: oraliqda yangi kiruvchi xabar unreadCount'ni oshirgan bo'lsa,
    // qiymatni qayta hisoblaymiz (yo'qolgan inkrementni yozib yubormaslik uchun).
    const updated = await prisma.conversation.updateMany({
      where: { id: conversationId, workspaceId, unreadCount: current.unreadCount },
      data: { unreadCount: nextUnreadCount },
    })
    if (updated.count > 0) {
      return { count: updated.count, unreadCount: nextUnreadCount }
    }
  }

  const latest = await findConversationUnreadSnapshot(conversationId)
  return { count: 0, unreadCount: latest?.unreadCount ?? 0 }
}

export async function findConversationUnreadSnapshot(id: string) {
  return prisma.conversation.findUnique({
    where: { id },
    select: { id: true, unreadCount: true },
  })
}

export async function countUnreadConversations(where: Prisma.ConversationWhereInput): Promise<number> {
  return prisma.conversation.count({ where })
}

export async function listConversationMessages(
  workspaceId: string,
  conversationId: string,
  limit: number,
  cursor?: string,
  mediaOnly = false
) {
  return prisma.message.findMany({
    where: {
      conversationId,
      workspaceId,
      deletedAt: null,
      ...(mediaOnly && {
        mediaUrl: { not: null },
        mediaType: { notIn: NOT_PHOTO_OR_VIDEO },
        OR: [{ mediaType: { startsWith: "image" } }, { mediaType: { startsWith: "video" } }],
      }),
    },
    take: limit + 1,
    cursor: cursor ? { id: cursor } : undefined,
    skip: cursor ? 1 : 0,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: messageSelect,
  })
}

export async function runConversationTransaction<T>(
  handler: (tx: TransactionClient) => Promise<T>
): Promise<T> {
  return prisma.$transaction(async (tx: TransactionClient) => handler(tx))
}

export async function createOutboundMessages(
  input: {
    workspaceId: string
    conversationId: string
    text: string
    attachments: Array<{
      url: string
      mediaType: string
    }>
    mediaGroupId: string | null
  },
  db: ConversationDbClient
) {
  const selectedMessages = []
  if (input.attachments.length > 0) {
    for (const [index, attachment] of input.attachments.entries()) {
      const createdMessage = await db.message.create({
        data: {
          workspaceId: input.workspaceId,
          conversationId: input.conversationId,
          direction: "out",
          text: index === 0 ? input.text : "",
          mediaUrl: attachment.url,
          mediaType: attachment.mediaType,
          mediaGroupId: input.mediaGroupId,
          status: "pending",
        },
        select: messageSelect,
      })
      selectedMessages.push(createdMessage)
    }

    return selectedMessages
  }

  const createdMessage = await db.message.create({
    data: {
      workspaceId: input.workspaceId,
      conversationId: input.conversationId,
      direction: "out",
      text: input.text,
      status: "pending",
    },
    select: messageSelect,
  })

  selectedMessages.push(createdMessage)
  return selectedMessages
}

export async function updateConversationAfterSend(
  id: string,
  data: {
    lastMessageAt: Date
    unreadCount: number
    slaStatus: string
    slaBreachAt: null
    firstResponseAt?: Date
  }
) {
  await prisma.conversation.update({
    where: { id },
    data,
  })
}

/** Atomik: faqat yuborilmagan chiquvchi xabar qayta navbatga o'tadi (ikki marta bosish xavfsiz). */
export async function markFailedMessagePending(
  workspaceId: string,
  conversationId: string,
  messageId: string
): Promise<boolean> {
  const { count } = await prisma.message.updateMany({
    where: { id: messageId, workspaceId, conversationId, direction: "out", status: "failed", deletedAt: null },
    data: { status: "pending", failureReason: null },
  })
  return count > 0
}

export async function findMessagesByIds(messageIds: string[]) {
  return prisma.message.findMany({
    where: { id: { in: messageIds } },
    select: messageSelect,
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  })
}

export async function findUniversityValidationRecord(workspaceId: string, universityId: string) {
  return prisma.university.findFirst({
    where: { id: universityId, workspaceId },
    select: { id: true, isActive: true },
  })
}

export async function findProgramValidationRecord(universityId: string, programId: string) {
  return prisma.program.findFirst({
    where: { id: programId, universityId },
    select: { id: true, isActive: true },
  })
}

export async function findStageByIdInPipeline(
  workspaceId: string,
  pipelineId: string,
  stageId: string
) {
  return prisma.stage.findFirst({
    where: { id: stageId, pipelineId, workspaceId },
    select: {
      id: true,
      stageType: true,
      pipelineId: true,
      pipeline: {
        select: {
          orgUnitId: true,
          entityType: true,
        },
      },
    },
  })
}

export async function findConversationContact(workspaceId: string, contactId: string) {
  return prisma.contact.findFirst({
    where: { id: contactId, workspaceId, deletedAt: null },
  })
}

export async function findLatestActiveLeadByContact(workspaceId: string, contactId: string) {
  return prisma.lead.findFirst({
    where: {
      workspaceId,
      contactId,
      deletedAt: null,
      status: { notIn: ["CONVERTED", "JUNK"] },
    },
    orderBy: [{ createdAt: "desc" }],
    select: { id: true },
  })
}

export async function executeConversationEntityTransaction(
  input: {
    workspaceId: string
    conversationId: string
    externalChatId: string
    leadSourceId: string
    serviceTypeId: string | null
    universityId: string | null
    facultyId: string | null
    programId: string | null
    contactName: string
    ownerId: string
    username: string
    provider: Provider
    leadTitle: string
    leadStatus: string
    pipelineId?: string
    stageId?: string
    valueCents: number
    stageType: string | null
    customFieldEntityType: "lead" | "deal"
    linkedLeadId: string | null
    contactAge?: number
  },
  handler: (tx: TransactionClient) => Promise<{
    contact: { id: string; name: string | null; leadSourceId: string | null; serviceTypeId: string | null; universityId: string | null; facultyId: string | null; programId: string | null }
    lead: { id: string; title: string | null } | null
    deal: { id: string; title: string | null } | null
  }>
) {
  return prisma.$transaction(async (tx: TransactionClient) => handler(tx))
}

export async function softDeleteMessage(messageId: string) {
  return prisma.message.update({
    where: { id: messageId },
    data: { deletedAt: new Date() },
  })
}
