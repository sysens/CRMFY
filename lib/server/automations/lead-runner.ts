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
 *  - lead.created        → lid tushgan ustunning "stage_entry" robotlari va "lead_created"
 *                          (bitim voronkasiga bog'langan qoidalardan faqat round-robin)
 */
import { bumpDashboardCacheVersion } from "../cache"
import { prisma } from "../db"
import { logger } from "../logger"
import { recordAuditLog } from "../audit-logger"
import { recordTimelineEvent, type AppEvent } from "../events"
import { enqueueWebhookDelivery, type WebhookDeliveryPayload } from "../webhooks"
import { createNotifications } from "../notifications"
import { findLeadColumnId } from "../lead-columns"
import { listLeadStages, normalizeLeadStageId, type LeadStageItem } from "../lead-stages"
import { assignLeadToUser, distributeUnassignedLead } from "../services/lead-distribution.service"
import { taskService } from "../services/task/task.service"
import { ReportedActionError, toTimelineReason } from "./action-errors"
import { readAutomationDepth, runInAutomationChain } from "./chain"
import { acquireAutomationRuleGuard } from "./guard"
import { resolveAutomationRecipients } from "./employee-alerts"
import {
  addTimelineCommentActionSchema,
  assignRoundRobinOnlineActionSchema,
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
import { RULE_RUN_ORDER } from "./types"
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
  pipelineId: string | null
  stageId: string | null
  triggerType: string
  triggerConfigJson: unknown
  conditionJson: unknown
  actions: Array<{ id: string; type: string; configJson: unknown; order: number }>
}

export type LeadPipeline = { id: string; stages: LeadStageItem[] }

/** Lid turgan ustunlar: semantik status har bir lid voronkasida o'z ustuniga ega. */
type LeadColumns = { stageIds: Set<string>; pipelineIds: Set<string> }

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

const leadRuleSelect = {
  id: true,
  workspaceId: true,
  kind: true,
  pipelineId: true,
  stageId: true,
  triggerType: true,
  triggerConfigJson: true,
  conditionJson: true,
  actions: { orderBy: { order: "asc" }, select: { id: true, type: true, configJson: true, order: true } },
} as const

function sameLeadStatus(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false
  return (normalizeLeadStageId(a) ?? a) === (normalizeLeadStageId(b) ?? b)
}

export async function loadLeadPipelines(workspaceId: string): Promise<LeadPipeline[]> {
  const pipelines = await prisma.pipeline.findMany({
    where: { workspaceId, entityType: "leads", deletedAt: null },
    select: { id: true },
  })
  return Promise.all(
    pipelines.map(async ({ id }) => ({ id, stages: await listLeadStages(workspaceId, id) }))
  )
}

function resolveLeadColumns(pipelines: readonly LeadPipeline[], statuses: ReadonlyArray<string | null>): LeadColumns {
  const columns: LeadColumns = { stageIds: new Set(), pipelineIds: new Set() }
  for (const status of statuses) {
    if (!status) continue
    columns.stageIds.add(normalizeLeadStageId(status) ?? status)
    for (const pipeline of pipelines) {
      const columnId = findLeadColumnId(pipeline.stages, status)
      if (!columnId) continue
      columns.stageIds.add(columnId)
      columns.pipelineIds.add(pipeline.id)
    }
  }
  return columns
}

function isInColumn(columns: LeadColumns, stageId: string): boolean {
  return columns.stageIds.has(normalizeLeadStageId(stageId) ?? stageId)
}

function leadDisplayName(lead: LeadRow): string {
  const composed = [lead.firstName, lead.lastName].filter(Boolean).join(" ").trim()
  return lead.name?.trim() || composed || lead.contact?.name?.trim() || ""
}

/** Lid turgan bosqich nomi; semantik status bir nechta voronkada bo'lsa, avval qoidaning o'z voronkasi olinadi */
function leadStageName(status: string, pipelines: readonly LeadPipeline[], rulePipelineId: string | null): string | null {
  const columns = pipelines.flatMap(({ id, stages }) => {
    const columnId = findLeadColumnId(stages, status)
    const name = stages.find((stage) => stage.id === columnId)?.name
    return name ? [{ pipelineId: id, name }] : []
  })
  return (columns.find((column) => column.pipelineId === rulePipelineId) ?? columns[0])?.name ?? null
}

function buildLeadTemplateVars(lead: LeadRow, stageName: string | null): AutomationTemplateVars {
  const name = leadDisplayName(lead)
  return {
    lead: {
      id: lead.id,
      name,
      phone: lead.phone ?? lead.contact?.phone ?? null,
      email: lead.email ?? lead.contact?.email ?? null,
      status: stageName ?? normalizeLeadStageId(lead.status) ?? lead.status,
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
  event: AppEvent,
  stageName: string | null
): Promise<void> {
  if (!LEAD_SUPPORTED_ACTION_TYPES.has(action.type as ActionType)) {
    logger.info({ ruleId: rule.id, actionType: action.type }, "[automation] action not supported for leads, skipped")
    await auditLeadAction({ rule, action, lead, status: "skipped", error: "unsupported_for_lead" })
    return
  }

  const vars = buildLeadTemplateVars(lead, stageName)
  const render = (text: string) => renderTemplateWithVars(text, null, vars)
  const workspaceId = lead.workspaceId
  const skip = async (reason: string) => {
    await recordTimelineEvent({
      workspaceId,
      entityType: TimelineEntityType.lead,
      entityId: lead.id,
      type: "automation.skipped",
      payload: { actionType: action.type, ruleId: rule.id, reason, via: "automation" },
    })
    await auditLeadAction({ rule, action, lead, status: "skipped", error: reason })
  }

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
          await skip("no_recipients")
          return
        }
        const title = render(config.title)
        const message = render(config.message)
        const link = `/leads?id=${lead.id}`
        const bucket = Math.floor(Date.now() / NOTIFICATION_DEDUPE_BUCKET_MS)
        await createNotifications(
          recipientIds.map((userId) => ({
            workspaceId,
            userId,
            title,
            body: message,
            type: "AUTOMATION",
            link,
            dedupeKey: `automation:${rule.id}:${action.id}:lead:${lead.id}:${userId}:${bucket}`,
          }))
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
          await skip("owner_not_found")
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
          select: { id: true, type: true, title: true, dueAt: true, ownerId: true },
        })
        await taskService.notifyTaskAssignment({
          workspaceId,
          taskId: task.id,
          title: task.title || "Yangi vazifa",
          userIds: [ownerId],
        })
        await bumpDashboardCacheVersion(workspaceId)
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
          await skip("user_not_member")
          return
        }
        // Mas'ul o'sha bo'lsa ham UNASSIGNED'dagi lid xodimga ko'rinmaydi — uni ustundan chiqarish kerak.
        if (lead.ownerId === parsed.data.userId && lead.status !== "UNASSIGNED") break
        const change = await assignLeadToUser({ workspaceId, leadId: lead.id, userId: parsed.data.userId })
        if (!change) {
          await auditLeadAction({ rule, action, lead, status: "skipped", error: "lead_not_found" })
          return
        }
        await recordTimelineEvent({
          workspaceId,
          entityType: TimelineEntityType.lead,
          entityId: lead.id,
          type: "automation.lead_owner_changed",
          payload: { fromUserId: change.previousOwnerId, toUserId: parsed.data.userId, via: "automation", ruleId: rule.id },
        })
        break
      }
      case "assign_round_robin_online": {
        const parsed = assignRoundRobinOnlineActionSchema.safeParse(action.configJson)
        if (!parsed.success) throw new Error("invalid_config")
        const result = await distributeUnassignedLead({ workspaceId, leadId: lead.id, robot: parsed.data })
        if (result.status !== "assigned") {
          await auditLeadAction({ rule, action, lead, status: "skipped", error: result.status })
          return
        }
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
            ...(result.success
              ? { messageId: result.messageId }
              : { reason: toTimelineReason(result.error, "sms_send_failed") }),
          },
        })
        if (!result.success) throw new ReportedActionError(result.error)
        break
      }
      default:
        break
    }
    await auditLeadAction({ rule, action, lead, status: "success" })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error"
    logger.error({ ruleId: rule.id, actionType: action.type, leadId: lead.id, error: message }, "[automation] lead action failed")
    if (!(error instanceof ReportedActionError)) {
      await recordTimelineEvent({
        workspaceId,
        entityType: TimelineEntityType.lead,
        entityId: lead.id,
        type: "automation.failed",
        payload: {
          actionType: action.type,
          actionId: action.id,
          ruleId: rule.id,
          error: toTimelineReason(message),
          via: "automation",
        },
      })
    }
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
  pipelines: readonly LeadPipeline[]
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
      // Oldingi robot yoki amal mas'ul biriktirgan bo'lishi mumkin: vazifa va bildirishnoma yangi mas'ulga boradi
      const lead = await loadLead(input.lead.workspaceId, input.lead.id)
      if (!lead) return
      const stageName = leadStageName(lead.status, input.pipelines, input.rule.pipelineId)
      await runLeadAction(action, input.rule, lead, input.event, stageName)
      // Lidda kutish ishlamaydi — undan keyingi amallar (masalan SMS) darhol ketib qolmasligi kerak.
      if (action.type === "wait_delay") break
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
    select: leadRuleSelect,
    orderBy: RULE_RUN_ORDER,
  })
  if (rules.length === 0) return

  const pipelines = await loadLeadPipelines(input.workspaceId)
  const toColumns = resolveLeadColumns(pipelines, [toStatus])
  const fromColumns = resolveLeadColumns(pipelines, [fromStatus])
  // NEW → "Yangi lid" ustuni ID'si kabi o'zgarishda karta joyidan siljimaydi, robot takrorlanmasin.
  const isEntering = (stageId: string) => isInColumn(toColumns, stageId) && !isInColumn(fromColumns, stageId)

  for (const rule of rules) {
    if (rule.triggerType === "stage_entry") {
      const parsed = stageEntryTriggerSchema.safeParse(rule.triggerConfigJson)
      if (!parsed.success || !isEntering(parsed.data.stageId)) continue
    } else {
      const parsed = leadStatusChangedTriggerSchema.safeParse(rule.triggerConfigJson)
      if (!parsed.success || !isEntering(parsed.data.toStatus)) continue
      if (parsed.data.fromStatus && !isInColumn(fromColumns, parsed.data.fromStatus)) continue
    }

    await executeLeadRule({ rule, lead, pipelines, event: input.event })
  }
}

/**
 * lead.created → "lead_created" qoidalari va lid tushgan ustunning "stage_entry" robotlari.
 * "Istalgan voronka" yoki lid voronkasiga mos qoidalar barcha xavfsiz amallarni bajaradi
 * (umumiy qoidaning bitimdagi takrori triggers.ts'da to'xtatiladi). Bitim voronkasi yoki
 * bosqichiga bog'langan qoidalar uchun faqat round-robin bajariladi.
 */
export async function runLeadCreatedEntityAutomations(input: {
  workspaceId: string
  leadId: string
  event: AppEvent
}): Promise<void> {
  const lead = await loadLead(input.workspaceId, input.leadId)
  if (!lead) return

  const rules = await prisma.automationRule.findMany({
    where: {
      workspaceId: input.workspaceId,
      enabled: true,
      kind: "rule",
      triggerType: { in: ["lead_created", "stage_entry"] },
    },
    select: leadRuleSelect,
    orderBy: RULE_RUN_ORDER,
  })
  if (rules.length === 0) return

  const createdStatus = typeof input.event.payload?.status === "string" ? input.event.payload.status : lead.status
  const pipelines = await loadLeadPipelines(input.workspaceId)
  const createdColumns = resolveLeadColumns(pipelines, [createdStatus])
  // Navbat kutgan paytda lid tarqatilgan bo'lishi mumkin — "yaratilganda" qoidasiga ikkala ustun ham mos.
  const columns = resolveLeadColumns(pipelines, [createdStatus, lead.status])

  for (const rule of rules) {
    if (rule.triggerType === "stage_entry") {
      const parsed = stageEntryTriggerSchema.safeParse(rule.triggerConfigJson)
      // Lid boshqa ustunga o'tib bo'lgan bo'lsa, robotlarni lead.status_changed ishga tushiradi.
      if (!parsed.success || !sameLeadStatus(createdStatus, lead.status)) continue
      if (isInColumn(createdColumns, parsed.data.stageId)) {
        await executeLeadRule({ rule, lead, pipelines, event: input.event })
      }
      continue
    }

    const parsed = leadCreatedTriggerSchema.safeParse(rule.triggerConfigJson)
    if (!parsed.success) continue
    if (parsed.data.stageId && !isInColumn(columns, parsed.data.stageId)) continue

    const ruleStageId = parsed.data.stageId ?? rule.stageId
    const rulePipelineId = parsed.data.pipelineId ?? rule.pipelineId
    const appliesToLead = ruleStageId
      ? isInColumn(columns, ruleStageId)
      : rulePipelineId
        ? columns.pipelineIds.has(rulePipelineId)
        : !rule.conditionJson // shartlar bitim maydonlari bo'yicha — bunday umumiy qoida bitimda bajariladi

    if (appliesToLead) {
      await executeLeadRule({ rule, lead, pipelines, event: input.event })
      continue
    }

    if (rule.actions.some((action) => action.type === "assign_round_robin_online")) {
      await executeLeadRule({
        rule,
        lead,
        pipelines,
        event: input.event,
        actionFilter: (type) => type === "assign_round_robin_online",
      })
    }
  }
}
