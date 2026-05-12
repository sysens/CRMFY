import { decryptSecret } from "@/lib/server/crypto"
import { normalizePhone } from "@/lib/server/contacts"
import { prisma } from "@/lib/server/db"
import { sendHttpsmsMessage } from "@/lib/server/httpsms-client"
import { broadcastToWorkspace } from "@/lib/server/realtime"
import { orgStructureService } from "@/lib/server/services/org-structure"
import { sendWorkspaceEmail } from "@/lib/server/workspace-email"
import type { JsonObject, JsonValue } from "@/lib/shared/json"
import { Provider } from "@/lib/shared/prisma-enums"

import type { DealContext } from "./types"
import type {
  AddInternalChatMembersActionConfig,
  CreateFeedPostActionConfig,
  CreateInternalChatActionConfig,
  RecipientConfig,
  SendDirectEmployeeMessageActionConfig,
  SendEmployeeEmailActionConfig,
  SendEmployeeSmsActionConfig,
  SendInternalChatMessageActionConfig,
} from "./schemas"

export type EmployeeRecipient = {
  userId: string
  name: string | null
  email: string
  phone: string | null
}

export type EmployeeAlertResult = {
  recipientUserIds: string[]
}

export type CreatedFeedPostResult = EmployeeAlertResult & {
  postId: string
}

export type InternalChatResult = EmployeeAlertResult & {
  chatId: string
  messageId?: string
}

type HttpsmsCredentials = {
  encrypted?: boolean
  phoneNumber?: string
}

type HttpsmsAccount = {
  id: string
  accessTokenEncrypted: string
  externalId: string | null
  credentials: HttpsmsCredentials | null
}

export const AUTOMATION_NOTIFICATION_TYPE = "AUTOMATION"
const INTERNAL_CHAT_KIND_GROUP = "group"
const INTERNAL_CHAT_KIND_DIRECT = "direct"
const AUTOMATION_SOURCE = "automation"

function unique(values: string[]): string[] {
  return [...new Set(values.filter((value) => value.length > 0))]
}

function dealLink(dealId: string): string {
  return `/deals?id=${dealId}`
}

function buildEntityData(deal: DealContext) {
  return {
    dealId: deal.id,
    contactId: deal.contactId ?? undefined,
    entityType: "deal",
    entityId: deal.id,
  }
}

function readAssignedUserId(payloadJson: JsonValue | null | undefined): string | null {
  if (!payloadJson || typeof payloadJson !== "object" || Array.isArray(payloadJson)) {
    return null
  }

  const payload = payloadJson as JsonObject
  const assignedUserId = payload.assignedUserId
  return typeof assignedUserId === "string" && assignedUserId.trim().length > 0
    ? assignedUserId
    : null
}

async function resolveResponsibleUserId(workspaceId: string, deal: DealContext): Promise<string[]> {
  if (!deal.ownerId) return []
  const member = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId: deal.ownerId } },
    select: { userId: true },
  })
  return member ? [member.userId] : []
}

async function resolveResponsibleManagerUserIds(workspaceId: string, deal: DealContext): Promise<string[]> {
  if (!deal.ownerId) return []
  const member = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId: deal.ownerId } },
    select: { orgUnitId: true },
  })
  if (!member?.orgUnitId) return []

  const managerUserId = await orgStructureService.resolveManagerUserId(workspaceId, member.orgUnitId)
  if (!managerUserId || managerUserId === deal.ownerId) return []
  return resolveSpecificUserIds(workspaceId, [managerUserId])
}

async function resolveSpecificUserIds(workspaceId: string, recipientUserIds: string[]): Promise<string[]> {
  if (recipientUserIds.length === 0) return []
  const members = await prisma.workspaceMember.findMany({
    where: {
      workspaceId,
      userId: { in: unique(recipientUserIds) },
    },
    select: { userId: true },
  })
  return members.map((member) => member.userId)
}

async function resolveRoleUserIds(workspaceId: string, roleName: string | undefined): Promise<string[]> {
  if (!roleName) return []
  const normalizedRoleName = roleName.trim().toLowerCase()
  const members = await prisma.workspaceMember.findMany({
    where: {
      workspaceId,
      OR: [
        {
          customRole: {
            is: {
              name: {
                equals: roleName,
                mode: "insensitive",
              },
            },
          },
        },
        ...(normalizedRoleName === "admin" ? [{ role: "admin" as const }] : []),
      ],
    },
    select: { userId: true },
  })
  return members.map((member) => member.userId)
}

async function resolveOrgUnitUserIds(workspaceId: string, orgUnitId: string | undefined): Promise<string[]> {
  if (!orgUnitId) return []
  const members = await prisma.workspaceMember.findMany({
    where: {
      workspaceId,
      orgUnitId,
    },
    select: { userId: true },
  })
  return members.map((member) => member.userId)
}

async function resolveOrgManagerUserIds(workspaceId: string, orgUnitId: string | undefined): Promise<string[]> {
  if (!orgUnitId) return []
  const orgUnit = await prisma.orgUnit.findFirst({
    where: {
      id: orgUnitId,
      workspaceId,
      isActive: true,
    },
    select: { managerUserId: true },
  })
  if (!orgUnit?.managerUserId) return []
  return resolveSpecificUserIds(workspaceId, [orgUnit.managerUserId])
}

/**
 * Barcha workspace administratorlarini topadi (role === "admin").
 * Centralized inbox routing rejimida ROP'ga signal yuborish uchun ishlatamiz.
 */
async function resolveWorkspaceAdminUserIds(workspaceId: string): Promise<string[]> {
  const admins = await prisma.workspaceMember.findMany({
    where: { workspaceId, role: "admin" },
    select: { userId: true },
  })
  return admins.map((admin) => admin.userId)
}

/**
 * Deal bilan bog'liq Lead'ning birinchi (avtomatik) egasini topadi.
 * Bu UNASSIGNED stage'dan round-robin tarqalganda Lead'ga belgilangan
 * Operator — sotuv siklining boshlang'ich xodimi.
 */
async function resolveOriginalLeadOwnerUserIds(
  workspaceId: string,
  deal: DealContext
): Promise<string[]> {
  // Deal'ning Lead bilan bog'lanishi: Conversation.leadId yoki Deal.leadId
  // Eski schemada Deal.leadId field bor (03_crm.prisma:147). Topishga harakat qilamiz.
  const dealRow = await prisma.deal.findFirst({
    where: { id: deal.id, workspaceId },
    select: { leadId: true, contactId: true },
  })

  let leadId = dealRow?.leadId ?? null
  if (!leadId && dealRow?.contactId) {
    // Contact orqali eng oxirgi Lead'ni topamiz
    const lead = await prisma.lead.findFirst({
      where: {
        workspaceId,
        contactId: dealRow.contactId,
        deletedAt: null,
      },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    })
    leadId = lead?.id ?? null
  }

  if (!leadId) return []

  // Lead'ning hozirgi yoki o'tmishdagi egasi.
  // TimelineEvent orqali eng birinchi `lead_distributed` egasi olinishi ham mumkin.
  const lead = await prisma.lead.findFirst({
    where: { id: leadId, workspaceId },
    select: { ownerId: true },
  })
  if (lead?.ownerId) {
    return resolveSpecificUserIds(workspaceId, [lead.ownerId])
  }

  // Fallback: TimelineEvent.payloadJson.assignedUserId
  const timeline = await prisma.timelineEvent.findFirst({
    where: {
      workspaceId,
      entityType: "lead",
      entityId: leadId,
      type: "automation.lead_distributed",
    },
    orderBy: { createdAt: "asc" },
    select: { payloadJson: true },
  })
  const assignedUserId = readAssignedUserId(timeline?.payloadJson as JsonValue | null)
  if (assignedUserId) {
    return resolveSpecificUserIds(workspaceId, [assignedUserId])
  }
  return []
}

async function loadRecipients(workspaceId: string, userIds: string[]): Promise<EmployeeRecipient[]> {
  const members = await prisma.workspaceMember.findMany({
    where: {
      workspaceId,
      userId: { in: unique(userIds) },
    },
    select: {
      userId: true,
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
        },
      },
    },
  })

  return members.map((member) => ({
    userId: member.userId,
    name: member.user.name,
    email: member.user.email,
    phone: member.user.phone,
  }))
}

export async function resolveAutomationRecipients(
  workspaceId: string,
  deal: DealContext,
  config: RecipientConfig
): Promise<EmployeeRecipient[]> {
  const recipientType = config.recipientType ?? "responsible"
  const userIds = await (async () => {
    switch (recipientType) {
      case "responsible":
        return resolveResponsibleUserId(workspaceId, deal)
      case "responsible_manager":
        return resolveResponsibleManagerUserIds(workspaceId, deal)
      case "specific_users":
        return resolveSpecificUserIds(workspaceId, config.recipientUserIds ?? [])
      case "role":
        return resolveRoleUserIds(workspaceId, config.roleName)
      case "org_unit":
        return resolveOrgUnitUserIds(workspaceId, config.orgUnitId)
      case "org_manager":
        return resolveOrgManagerUserIds(workspaceId, config.orgUnitId)
      case "workspace_admin":
        return resolveWorkspaceAdminUserIds(workspaceId)
      case "original_lead_operator":
        return resolveOriginalLeadOwnerUserIds(workspaceId, deal)
    }
  })()

  return loadRecipients(workspaceId, userIds)
}

function ensureRecipients(recipients: EmployeeRecipient[]) {
  if (recipients.length === 0) {
    throw new Error("employee_recipients_not_found")
  }
}

async function createEmployeeNotifications(input: {
  workspaceId: string
  recipients: EmployeeRecipient[]
  title: string
  body: string
  link: string
  dedupePrefix: string
}) {
  if (input.recipients.length === 0) return

  await prisma.notification.createMany({
    data: input.recipients.map((recipient) => ({
      workspaceId: input.workspaceId,
      userId: recipient.userId,
      title: input.title,
      body: input.body,
      type: AUTOMATION_NOTIFICATION_TYPE,
      link: input.link,
      dedupeKey: `${input.dedupePrefix}:${recipient.userId}`,
    })),
    skipDuplicates: true,
  })

  broadcastToWorkspace(input.workspaceId, {
    type: "notification",
    payload: {
      title: input.title,
      message: input.body,
      type: "info",
      link: input.link,
    },
  })
}

export async function createAutomationFeedPost(input: {
  workspaceId: string
  deal: DealContext
  config: CreateFeedPostActionConfig
  title: string
  body: string
  authorUserId: string | null
}): Promise<CreatedFeedPostResult> {
  const recipients = await resolveAutomationRecipients(input.workspaceId, input.deal, input.config)
  ensureRecipients(recipients)

  const post = await prisma.internalFeedPost.create({
    data: {
      workspaceId: input.workspaceId,
      ...buildEntityData(input.deal),
      authorUserId: input.authorUserId ?? undefined,
      title: input.title,
      body: input.body,
      importance: input.config.importance,
      source: AUTOMATION_SOURCE,
      metadataJson: {
        action: "create_feed_post",
        recipientType: input.config.recipientType,
      },
      recipients: {
        createMany: {
          data: recipients.map((recipient) => ({
            workspaceId: input.workspaceId,
            userId: recipient.userId,
          })),
          skipDuplicates: true,
        },
      },
    },
    select: { id: true },
  })

  await createEmployeeNotifications({
    workspaceId: input.workspaceId,
    recipients,
    title: input.title,
    body: input.body,
    link: dealLink(input.deal.id),
    dedupePrefix: `internal-feed:${post.id}`,
  })

  return {
    postId: post.id,
    recipientUserIds: recipients.map((recipient) => recipient.userId),
  }
}

export async function createAutomationInternalChat(input: {
  workspaceId: string
  deal: DealContext
  config: CreateInternalChatActionConfig
  title: string
  initialMessage: string | null
  createdByUserId: string | null
}): Promise<InternalChatResult> {
  const recipients = await resolveAutomationRecipients(input.workspaceId, input.deal, input.config)
  ensureRecipients(recipients)

  const creatorMemberIds = input.createdByUserId
    ? await resolveSpecificUserIds(input.workspaceId, [input.createdByUserId])
    : []
  const memberUserIds = unique([...recipients.map((recipient) => recipient.userId), ...creatorMemberIds])
  const chat = await prisma.internalChat.create({
    data: {
      workspaceId: input.workspaceId,
      ...buildEntityData(input.deal),
      title: input.title,
      kind: INTERNAL_CHAT_KIND_GROUP,
      source: AUTOMATION_SOURCE,
      createdByUserId: creatorMemberIds[0] ?? undefined,
      members: {
        createMany: {
          data: memberUserIds.map((userId) => ({
            workspaceId: input.workspaceId,
            userId,
            role: userId === creatorMemberIds[0] ? "owner" : "member",
          })),
          skipDuplicates: true,
        },
      },
    },
    select: { id: true },
  })

  let messageId: string | undefined
  if (input.initialMessage) {
    const message = await prisma.internalChatMessage.create({
      data: {
        workspaceId: input.workspaceId,
        chatId: chat.id,
        senderUserId: creatorMemberIds[0] ?? undefined,
        body: input.initialMessage,
        source: AUTOMATION_SOURCE,
        metadataJson: { action: "create_internal_chat" },
      },
      select: { id: true },
    })
    messageId = message.id
  }

  await createEmployeeNotifications({
    workspaceId: input.workspaceId,
    recipients,
    title: input.title,
    body: input.initialMessage ?? "Yangi ichki guruh chat yaratildi",
    link: dealLink(input.deal.id),
    dedupePrefix: `internal-chat:${chat.id}`,
  })

  return {
    chatId: chat.id,
    messageId,
    recipientUserIds: recipients.map((recipient) => recipient.userId),
  }
}

async function resolveInternalChat(input: {
  workspaceId: string
  deal: DealContext
  chatId?: string
  chatReference: "latest_for_deal" | "by_id"
}) {
  if (input.chatReference === "by_id") {
    if (!input.chatId) throw new Error("internal_chat_id_required")
    const chat = await prisma.internalChat.findFirst({
      where: {
        id: input.chatId,
        workspaceId: input.workspaceId,
      },
      select: { id: true, title: true },
    })
    if (!chat) throw new Error("internal_chat_not_found")
    return chat
  }

  const chat = await prisma.internalChat.findFirst({
    where: {
      workspaceId: input.workspaceId,
      dealId: input.deal.id,
      kind: INTERNAL_CHAT_KIND_GROUP,
    },
    orderBy: { createdAt: "desc" },
    select: { id: true, title: true },
  })
  if (!chat) throw new Error("internal_chat_not_found")
  return chat
}

export async function addAutomationInternalChatMembers(input: {
  workspaceId: string
  deal: DealContext
  config: AddInternalChatMembersActionConfig
}): Promise<InternalChatResult> {
  const [chat, recipients] = await Promise.all([
    resolveInternalChat({
      workspaceId: input.workspaceId,
      deal: input.deal,
      chatId: input.config.chatId,
      chatReference: input.config.chatReference,
    }),
    resolveAutomationRecipients(input.workspaceId, input.deal, input.config),
  ])
  ensureRecipients(recipients)

  await prisma.internalChatMember.createMany({
    data: recipients.map((recipient) => ({
      workspaceId: input.workspaceId,
      chatId: chat.id,
      userId: recipient.userId,
      role: "member",
    })),
    skipDuplicates: true,
  })

  await createEmployeeNotifications({
    workspaceId: input.workspaceId,
    recipients,
    title: chat.title,
    body: "Siz ichki guruh chatga qo‘shildingiz",
    link: dealLink(input.deal.id),
    dedupePrefix: `internal-chat-member:${chat.id}:${Date.now()}`,
  })

  return {
    chatId: chat.id,
    recipientUserIds: recipients.map((recipient) => recipient.userId),
  }
}

export async function sendAutomationInternalChatMessage(input: {
  workspaceId: string
  deal: DealContext
  config: SendInternalChatMessageActionConfig
  body: string
}): Promise<InternalChatResult> {
  const chat = await resolveInternalChat({
    workspaceId: input.workspaceId,
    deal: input.deal,
    chatId: input.config.chatId,
    chatReference: input.config.chatReference,
  })

  const message = await prisma.internalChatMessage.create({
    data: {
      workspaceId: input.workspaceId,
      chatId: chat.id,
      senderUserId: input.config.senderUserId ?? undefined,
      body: input.body,
      source: AUTOMATION_SOURCE,
      metadataJson: { action: "send_internal_chat_message" },
    },
    select: { id: true },
  })

  const members = await prisma.internalChatMember.findMany({
    where: {
      workspaceId: input.workspaceId,
      chatId: chat.id,
    },
    select: {
      userId: true,
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
        },
      },
    },
  })
  const recipients = members.map((member) => ({
    userId: member.userId,
    name: member.user.name,
    email: member.user.email,
    phone: member.user.phone,
  }))

  await createEmployeeNotifications({
    workspaceId: input.workspaceId,
    recipients,
    title: chat.title,
    body: input.body,
    link: dealLink(input.deal.id),
    dedupePrefix: `internal-chat-message:${message.id}`,
  })

  return {
    chatId: chat.id,
    messageId: message.id,
    recipientUserIds: recipients.map((recipient) => recipient.userId),
  }
}

export async function sendDirectEmployeeMessage(input: {
  workspaceId: string
  deal: DealContext
  config: SendDirectEmployeeMessageActionConfig
  body: string
}): Promise<InternalChatResult> {
  const recipients = await resolveAutomationRecipients(input.workspaceId, input.deal, input.config)
  ensureRecipients(recipients)
  const senderIds = input.config.senderUserId
    ? await resolveSpecificUserIds(input.workspaceId, [input.config.senderUserId])
    : []
  const senderUserId = senderIds[0] ?? null
  const createdChatIds: string[] = []
  const createdMessageIds: string[] = []

  for (const recipient of recipients) {
    const memberUserIds = unique([recipient.userId, ...(senderUserId ? [senderUserId] : [])])
    const chat = await prisma.internalChat.create({
      data: {
        workspaceId: input.workspaceId,
        ...buildEntityData(input.deal),
        title: recipient.name ? `${recipient.name} uchun xabar` : "Xodimga xabar",
        kind: INTERNAL_CHAT_KIND_DIRECT,
        source: AUTOMATION_SOURCE,
        createdByUserId: senderUserId ?? undefined,
        members: {
          createMany: {
            data: memberUserIds.map((userId) => ({
              workspaceId: input.workspaceId,
              userId,
              role: userId === senderUserId ? "owner" : "member",
            })),
            skipDuplicates: true,
          },
        },
      },
      select: { id: true },
    })
    const message = await prisma.internalChatMessage.create({
      data: {
        workspaceId: input.workspaceId,
        chatId: chat.id,
        senderUserId: senderUserId ?? undefined,
        body: input.body,
        source: AUTOMATION_SOURCE,
        metadataJson: { action: "send_direct_employee_message" },
      },
      select: { id: true },
    })
    createdChatIds.push(chat.id)
    createdMessageIds.push(message.id)
  }

  await createEmployeeNotifications({
    workspaceId: input.workspaceId,
    recipients,
    title: "Ichki xabar",
    body: input.body,
    link: dealLink(input.deal.id),
    dedupePrefix: `direct-message:${createdMessageIds.join("-")}`,
  })

  return {
    chatId: createdChatIds[0] ?? "",
    messageId: createdMessageIds[0],
    recipientUserIds: recipients.map((recipient) => recipient.userId),
  }
}

export async function sendEmployeeEmail(input: {
  workspaceId: string
  deal: DealContext
  config: SendEmployeeEmailActionConfig
  subject: string
  body: string
}): Promise<EmployeeAlertResult> {
  const recipients = await resolveAutomationRecipients(input.workspaceId, input.deal, input.config)
  ensureRecipients(recipients)
  const recipientsWithEmail = recipients.filter((recipient) => recipient.email.length > 0)
  if (recipientsWithEmail.length === 0) {
    throw new Error("employee_email_recipients_not_found")
  }

  const failures: string[] = []
  for (const recipient of recipientsWithEmail) {
    const result = await sendWorkspaceEmail({
      workspaceId: input.workspaceId,
      to: recipient.email,
      subject: input.subject,
      text: input.body,
      html: input.body,
    })
    if (!result.success) {
      failures.push(`${recipient.email}: ${result.error}`)
    }
  }

  if (failures.length > 0) {
    throw new Error(`employee_email_failed:${failures.join("; ")}`)
  }

  return {
    recipientUserIds: recipientsWithEmail.map((recipient) => recipient.userId),
  }
}

async function getActiveHttpsmsAccount(workspaceId: string): Promise<HttpsmsAccount | null> {
  const account = await prisma.channelAccount.findFirst({
    where: {
      workspaceId,
      provider: Provider.httpsms,
      status: "active",
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      accessTokenEncrypted: true,
      externalId: true,
      credentials: true,
    },
  })

  return account as HttpsmsAccount | null
}

export async function sendEmployeeSms(input: {
  workspaceId: string
  deal: DealContext
  config: SendEmployeeSmsActionConfig
  body: string
}): Promise<EmployeeAlertResult> {
  const [recipients, account] = await Promise.all([
    resolveAutomationRecipients(input.workspaceId, input.deal, input.config),
    getActiveHttpsmsAccount(input.workspaceId),
  ])
  ensureRecipients(recipients)
  if (!account) {
    throw new Error("employee_sms_provider_not_configured")
  }

  const apiKey = decryptSecret(account.accessTokenEncrypted)
  const from = account.externalId || account.credentials?.phoneNumber
  if (!apiKey || !from) {
    throw new Error("employee_sms_provider_invalid")
  }

  const recipientsWithPhone = recipients
    .map((recipient) => ({
      ...recipient,
      phone: normalizePhone(recipient.phone),
    }))
    .filter((recipient): recipient is EmployeeRecipient & { phone: string } => Boolean(recipient.phone))
  if (recipientsWithPhone.length === 0) {
    throw new Error("employee_sms_recipients_phone_not_found")
  }

  const failures: string[] = []
  for (const recipient of recipientsWithPhone) {
    try {
      await sendHttpsmsMessage({
        apiKey,
        from,
        to: recipient.phone,
        content: input.body,
        encrypted: Boolean(account.credentials?.encrypted),
        requestId: `automation-employee-sms-${input.deal.id}-${recipient.userId}-${Date.now()}`,
      })
    } catch (error) {
      failures.push(`${recipient.userId}: ${error instanceof Error ? error.message : "send_failed"}`)
    }
  }

  if (failures.length > 0) {
    throw new Error(`employee_sms_failed:${failures.join("; ")}`)
  }

  return {
    recipientUserIds: recipientsWithPhone.map((recipient) => recipient.userId),
  }
}
