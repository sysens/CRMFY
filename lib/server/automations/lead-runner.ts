/**
 * Lid (Lead) entity'si uchun robotlar.
 *
 * Asosiy robot runner bitim (Deal) konteksti uchun yozilgan — uni lidga to'g'ridan-to'g'ri
 * qo'llash xavfli. Shu sababli lidlar uchun xavfsiz amallar to'plami alohida bajariladi
 * (LEAD_SUPPORTED_ACTION_TYPES). Qolgan amallar qoida saqlanayotganda rad etiladi va
 * runtime'da audit bilan o'tkazib yuboriladi.
 *
 * Qo'llab-quvvatlanadigan triggerlar:
 *  - lead.status_changed → "stage_entry" (stageId = lid statusi/ustuni) va "lead_status_changed"
 *  - lead.created        → "lead_created" (qoida lid ustuniga bog'langan bo'lsa barcha xavfsiz
 *                          amallar; aks holda — avvalgidek faqat round-robin)
 */
import { prisma } from "../db"
import { logger } from "../logger"
import { recordAuditLog } from "../audit-logger"
import { recordTimelineEvent, type AppEvent } from "../events"
import { enqueueWebhookDelivery, type WebhookDeliveryPayload } from "../webhooks"
import { broadcastToUsers } from "../pusher"
import { normalizeLeadStageId } from "../lead-stages"
import { distributeUnassignedLead } from "../services/lead-distribution.service"
import { readAutomationDepth, runInAutomationChain } from "./chain"
import { acquireAutomationRuleGuard } from "./guard"
import { resolveAutomationRecipients } from "./employee-alerts"
import {
  addTimelineCommentActionSchema,
  assignUserActionSchema,
  createTaskActionSchema,
  leadCreatedTriggerSchema,
  leadStatusChangedTriggerSchema,
  scheduleActivityActionSchema,
  sendNotificationActionSchema,
  sendSmsActionSchema,
  sendWebhookActionSchema,
  stageEntryTriggerSchema,
} from "./schemas"
import { maskPhone, sendAutomationSms } from "./sms"
import { renderTemplateWithVars, type AutomationTemplateVars } from "./templates"
import type { DealContext } from "./types"
import type { ActionType } from "@/lib/types/automation"
import { TimelineEntityType } from "@/lib/shared/prisma-enums"

export const LEAD_SUPPORTED_ACTION_TYPES: ReadonlySet<ActionType> = new Set<ActionType>([
  "send_notification",
  "create_task",
  "schedule_activity",
  "assign_user",
  "assign_round_robin_online",
  "add_timeline_comment",
  "send_webhook",
  "send_sms",
])

const NOTIFICATION_DEDUPE_BUCKET_MS = 60_000

type LeadRow = {
  id: string
  workspaceId: string
  ownerId: string | null
  contactId: string | null
  status: string
  name: string | null
  firstName: string | null
  lastName: string | null
  phone: string | null
  email: string | null
  contact: { name: string | null; phone: string | null; email: string | null } | null
  owner: { name: string | null } | null
}

type LeadRuleRecord = {
  id: string
  workspaceId: string
  kind: string
  stageId: string | null
  triggerType: string
  triggerConfigJson: unknown
  actions: Array<{ id: string; type: string; configJson: unknown; order: number }>
}

const leadSelect = {
  id: true,
  workspaceId: true,
  ownerId: true,
  contactId: true,
  status: true,
  name: true,
  firstName: true,
  lastName: true,
  phone: true,
  email: true,
  contact: { select: { name: true, phone: true, email: true } },
  owner: { select: { name: true } },
} as const

function sameLeadStatus(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false
  return (normalizeLeadStageId(a) ?? a) === (normalizeLeadStageId(b) ?? b)
}

function leadDisplayName(lead: LeadRow): string {
  const composed = [lead.firstName, lead.lastName].filter(Boolean).join(" ").trim()
  return lead.name?.trim() || composed || lead.contact?.name?.trim() || ""
}

function buildLeadTemplateVars(lead: LeadRow): AutomationTemplateVars {
  const name = leadDisplayName(lead)
  return {
    lead: {
      id: lead.id,
      name,
      phone: lead.phone ?? lead.contact?.phone ?? null,
      email: lead.email ?? lead.contact?.email ?? null,
      status: normalizeLeadStageId(lead.status) ?? lead.status,
    },
    contact: {
      name: lead.contact?.name ?? name,
      phone: lead.contact?.phone ?? lead.phone,
      email: lead.contact?.email ?? lead.email,
    },
    owner: { name: lead.owner?.name ?? null },
  }
}

/** Mavjud recipient resolver'ni qayta ishlatish uchun lidni minimal "deal" ko'rinishiga keltiramiz. */
function toRecipientContext(lead: LeadRow): DealContext {
  return {
    id: lead.id,
    workspaceId: lead.workspaceId,
    stageId: lead.status,
    pipelineId: "",
    contactId: lead.contactId,
    ownerId: lead.ownerId,
    tags: [],
  }
}

async function isWorkspaceMember(workspaceId: string, userId: string | null | undefined): Promise<boolean> {
  if (!userId) return false
  const member = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    select: { userId: true },
  })
  return Boolean(member)
}

async function auditLeadAction(input: {
  rule: LeadRuleRecord
  action: { id: string; type: string }
  lead: LeadRow
  status: "success" | "failed" | "invalid" | "skipped"
  error?: string
}) {
  await recordAuditLog({
    workspaceId: input.rule.workspaceId,
    userId: input.lead.ownerId ?? undefined,
    action: "automation.action.execute",
    entityType: "automation_rule",
    entityId: input.rule.id,
    payload: {
      actionId: input.action.id,
      actionType: input.action.type,
      triggerType: input.rule.triggerType,
      leadId: input.lead.id,
      entity: "lead",
      status: input.status,
      error: input.error,
    },
  })
}

async function runLeadAction(
  action: LeadRuleRecord["actions"][number],
  rule: LeadRuleRecord,
  lead: LeadRow,
  event: AppEvent
): Promise<void> {
  if (!LEAD_SUPPORTED_ACTION_TYPES.has(action.type as ActionType)) {
    logger.info({ ruleId: rule.id, actionType: action.type }, "[automation] action not supported for leads, skipped")
    await auditLeadAction({ rule, action, lead, status: "skipped", error: "unsupported_for_lead" })
    return
  }

  const vars = buildLeadTemplateVars(lead)
  const render = (text: string) => renderTemplateWithVars(text, null, vars)
  const workspaceId = lead.workspaceId

  try {
    switch (action.type) {
      case "send_notification": {
        const parsed = sendNotificationActionSchema.safeParse(action.configJson)
        if (!parsed.success) throw new Error("invalid_config")
        const config = parsed.data
        let recipientIds: string[]
        if (config.recipientId) {
          recipientIds = (await isWorkspaceMember(workspaceId, config.recipientId)) ? [config.recipientId] : []
        } else if (config.recipientType === "original_lead_operator") {
          recipientIds = (await isWorkspaceMember(workspaceId, lead.ownerId)) && lead.ownerId ? [lead.ownerId] : []
        } else {
          recipientIds = (await resolveAutomationRecipients(workspaceId, toRecipientContext(lead), config)).map(
            (recipient) => recipient.userId
          )
        }
        if (recipientIds.length === 0) {
          await auditLeadAction({ rule, action, lead, status: "skipped", error: "no_recipients" })
          return
        }
        const title = render(config.title)
        const message = render(config.message)
        const link = `/leads?id=${lead.id}`
        const bucket = Math.floor(Date.now() / NOTIFICATION_DEDUPE_BUCKET_MS)
        await prisma.notification.createMany({
          data: recipientIds.map((userId) => ({
            workspaceId,
            userId,
            title,
            body: message,
            type: "AUTOMATION",
            link,
            dedupeKey: `automation:${rule.id}:${action.id}:lead:${lead.id}:${userId}:${bucket}`,
          })),
          skipDuplicates: true,
        })
        await broadcastToUsers(recipientIds, "notification", { title, message, type: "info", link }).catch(
          (error: unknown) => logger.warn({ err: error }, "[automation] lead notification realtime failed")
        )
        break
      }
      case "create_task":
      case "schedule_activity": {
        const parsed =
          action.type === "create_task"
            ? createTaskActionSchema.safeParse(action.configJson)
            : scheduleActivityActionSchema.safeParse(action.configJson)
        if (!parsed.success) throw new Error("invalid_config")
        const config = parsed.data
        const configuredOwnerValid = config.ownerId ? await isWorkspaceMember(workspaceId, config.ownerId) : false
        const ownerId = configuredOwnerValid ? config.ownerId! : lead.ownerId
        if (!ownerId || !(await isWorkspaceMember(workspaceId, ownerId))) {
          await auditLeadAction({ rule, action, lead, status: "skipped", error: "owner_not_found" })
          return
        }
        const dueAt = new Date(Date.now() + (config.dueInMinutes ?? 0) * 60_000)
        const reminderAt =
          typeof config.reminderInMinutes === "number"
            ? new Date(Math.max(Date.now(), dueAt.getTime() - config.reminderInMinutes * 60_000))
            : undefined
        const task = await prisma.task.create({
          data: {
            workspaceId,
            type: config.type,
            title: config.title ? render(config.title) : undefined,
            description: config.description ? render(config.description) : undefined,
            dueAt,
            reminderAt,
            leadId: lead.id,
            contactId: lead.contactId ?? undefined,
            ownerId,
          },
          select: { id: true, type: true, dueAt: true, ownerId: true },
        })
        await recordTimelineEvent({
          workspaceId,
          entityType: TimelineEntityType.task,
          entityId: task.id,
          type: "task.created",
          payload: { via: "automation", leadId: lead.id, type: task.type, dueAt: task.dueAt, ownerId: task.ownerId },
        })
        break
      }
      case "assign_user": {
        const parsed = assignUserActionSchema.safeParse(action.configJson)
        if (!parsed.success) throw new Error("invalid_config")
        if (!(await isWorkspaceMember(workspaceId, parsed.data.userId))) {
          await auditLeadAction({ rule, action, lead, status: "skipped", error: "user_not_member" })
          return
        }
        if (lead.ownerId === parsed.data.userId) break
        await prisma.lead.updateMany({
          where: { id: lead.id, workspaceId, deletedAt: null },
          data: { ownerId: parsed.data.userId },
        })
        await recordTimelineEvent({
          workspaceId,
          entityType: TimelineEntityType.lead,
          entityId: lead.id,
          type: "automation.lead_owner_changed",
          payload: { fromUserId: lead.ownerId, toUserId: parsed.data.userId, via: "automation", ruleId: rule.id },
        })
        break
      }
      case "assign_round_robin_online": {
        await distributeUnassignedLead({ workspaceId, leadId: lead.id })
        break
      }
      case "add_timeline_comment": {
        const parsed = addTimelineCommentActionSchema.safeParse(action.configJson)
        if (!parsed.success) throw new Error("invalid_config")
        await recordTimelineEvent({
          workspaceId,
          entityType: TimelineEntityType.lead,
          entityId: lead.id,
          type: "automation.comment_added",
          payload: { comment: render(parsed.data.comment), via: "automation", ruleId: rule.id },
        })
        break
      }
      case "send_webhook": {
        const parsed = sendWebhookActionSchema.safeParse(action.configJson)
        if (!parsed.success) throw new Error("invalid_config")
        const delivery: WebhookDeliveryPayload = {
          // Secret job'ga ko'chirilmaydi — yetkazish vaqtida AutomationAction'dan o'qiladi.
          subscriptionId: `automation:${rule.id}:${action.id}`,
          url: parsed.data.url,
          event: {
            name: event.name,
            workspaceId,
            entityId: lead.id,
            payload: { ...(event.payload ?? {}), leadId: lead.id, entity: "lead" },
            timestamp: new Date().toISOString(),
          },
          attempt: 1,
          maxAttempts: 5,
        }
        await enqueueWebhookDelivery(delivery)
        break
      }
      case "send_sms": {
        const parsed = sendSmsActionSchema.safeParse(action.configJson)
        if (!parsed.success) throw new Error("invalid_config")
        const rawPhone = parsed.data.phone?.trim() ? render(parsed.data.phone) : vars.contact?.phone ?? null
        const result = await sendAutomationSms({
          workspaceId,
          to: rawPhone,
          body: render(parsed.data.body),
          requestId: `automation-sms-${rule.id}-${action.id}-${lead.id}-${Date.now()}`,
        })
        await recordTimelineEvent({
          workspaceId,
          entityType: TimelineEntityType.lead,
          entityId: lead.id,
          type: result.success ? "automation.sms_sent" : "automation.sms_failed",
          payload: {
            phone: maskPhone(result.to),
            via: "automation",
            ruleId: rule.id,
            ...(result.success ? { messageId: result.messageId } : { reason: result.error }),
          },
        })
        if (!result.success) throw new Error(result.error)
        break
      }
      default:
        break
    }
    await auditLeadAction({ rule, action, lead, status: "success" })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error"
    logger.error({ ruleId: rule.id, actionType: action.type, leadId: lead.id, error: message }, "[automation] lead action failed")
    await recordTimelineEvent({
      workspaceId,
      entityType: TimelineEntityType.lead,
      entityId: lead.id,
      type: "automation.failed",
      payload: { actionType: action.type, actionId: action.id, ruleId: rule.id, error: message, via: "automation" },
    })
    await auditLeadAction({
      rule,
      action,
      lead,
      status: message === "invalid_config" ? "invalid" : "failed",
      error: message,
    })
  }
}

async function executeLeadRule(input: {
  rule: LeadRuleRecord
  lead: LeadRow
  event: AppEvent
  actionFilter?: (actionType: string) => boolean
}): Promise<void> {
  const depth = readAutomationDepth(input.event.payload)
  if (!(await acquireAutomationRuleGuard({ ruleId: input.rule.id, entityId: input.lead.id, depth }))) return

  const actions = [...input.rule.actions]
    .sort((a, b) => a.order - b.order)
    .filter((action) => (input.actionFilter ? input.actionFilter(action.type) : true))

  await runInAutomationChain({ triggerPayload: input.event.payload, ruleId: input.rule.id }, async () => {
    for (const action of actions) {
      await runLeadAction(action, input.rule, input.lead, input.event)
    }
  })
}

async function loadLead(workspaceId: string, leadId: string): Promise<LeadRow | null> {
  return prisma.lead.findFirst({
    where: { id: leadId, workspaceId, deletedAt: null },
    select: leadSelect,
  })
}

/** lead.status_changed → lid ustuniga bog'langan robotlar. */
export async function runLeadStatusChangedAutomations(input: {
  workspaceId: string
  leadId: string
  event: AppEvent
}): Promise<void> {
  const toStatus = typeof input.event.payload?.toStatus === "string" ? input.event.payload.toStatus : null
  const fromStatus = typeof input.event.payload?.fromStatus === "string" ? input.event.payload.fromStatus : null
  if (!toStatus) return

  const lead = await loadLead(input.workspaceId, input.leadId)
  if (!lead) return
  // Event eskirgan bo'lsa (lid yana boshqa statusga o'tgan) — o'tkazib yuboramiz.
  if (!sameLeadStatus(lead.status, toStatus)) return

  const rules = await prisma.automationRule.findMany({
    where: {
      workspaceId: input.workspaceId,
      enabled: true,
      kind: "rule",
      triggerType: { in: ["stage_entry", "lead_status_changed"] },
    },
    select: {
      id: true,
      workspaceId: true,
      kind: true,
      stageId: true,
      triggerType: true,
      triggerConfigJson: true,
      actions: { orderBy: { order: "asc" }, select: { id: true, type: true, configJson: true, order: true } },
    },
  })

  for (const rule of rules) {
    if (rule.triggerType === "stage_entry") {
      const parsed = stageEntryTriggerSchema.safeParse(rule.triggerConfigJson)
      if (!parsed.success || !sameLeadStatus(parsed.data.stageId, toStatus)) continue
    } else {
      const parsed = leadStatusChangedTriggerSchema.safeParse(rule.triggerConfigJson)
      if (!parsed.success || !sameLeadStatus(parsed.data.toStatus, toStatus)) continue
      if (parsed.data.fromStatus && !sameLeadStatus(parsed.data.fromStatus, fromStatus)) continue
    }

    await executeLeadRule({ rule, lead, event: input.event })
  }
}

/**
 * lead.created → "lead_created" qoidalari.
 * Lid ustuniga bog'langan (rule.stageId yoki trigger stageId lid statusiga teng) qoidalar
 * barcha xavfsiz amallarni bajaradi. Bog'lanmagan (umumiy) qoidalar bitim yaratilganda ham
 * ishlagani uchun ikki marta ishlamasligi maqsadida lid uchun faqat round-robin bajariladi.
 */
export async function runLeadCreatedEntityAutomations(input: {
  workspaceId: string
  leadId: string
  event: AppEvent
}): Promise<void> {
  const lead = await loadLead(input.workspaceId, input.leadId)
  if (!lead) return

  const rules = await prisma.automationRule.findMany({
    where: { workspaceId: input.workspaceId, enabled: true, kind: "rule", triggerType: "lead_created" },
    select: {
      id: true,
      workspaceId: true,
      kind: true,
      stageId: true,
      triggerType: true,
      triggerConfigJson: true,
      actions: { orderBy: { order: "asc" }, select: { id: true, type: true, configJson: true, order: true } },
    },
  })

  for (const rule of rules) {
    const parsed = leadCreatedTriggerSchema.safeParse(rule.triggerConfigJson)
    if (!parsed.success) continue
    const configuredStageId = parsed.data.stageId ?? null
    if (configuredStageId && !sameLeadStatus(configuredStageId, lead.status)) continue

    const isLeadScoped =
      sameLeadStatus(configuredStageId, lead.status) || sameLeadStatus(rule.stageId, lead.status)

    if (isLeadScoped) {
      await executeLeadRule({ rule, lead, event: input.event })
      continue
    }

    // Avvalgi xatti-harakat: umumiy qoidalar uchun faqat round-robin taqsimlash.
    if (rule.actions.some((action) => action.type === "assign_round_robin_online")) {
      await executeLeadRule({
        rule,
        lead,
        event: input.event,
        actionFilter: (type) => type === "assign_round_robin_online",
      })
    }
  }
}
