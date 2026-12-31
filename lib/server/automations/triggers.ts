import { prisma } from "../db"
import type { AppEvent } from "../events"
import { runActionsSequentially } from "./actions"
import { shouldRunAutomationForDeal } from "./conditions"
import { buildDealContext, reloadDealContext } from "./deal-context"
import { scheduleTimeBasedRules } from "./timers"
import {
  stageEntryTriggerSchema,
  leadCreatedTriggerSchema,
  messageReceivedTriggerSchema,
  firstMessageReceivedTriggerSchema,
  customerMessageKeywordTriggerSchema,
  callTriggerSchema,
  feedbackFormSubmittedTriggerSchema,
  chatAcceptedTriggerSchema,
  emailActivityTriggerSchema,
  taskStatusChangedTriggerSchema,
  documentActivityTriggerSchema,
  paymentActivityTriggerSchema,
  deliveryActivityTriggerSchema,
  itemFieldChangedTriggerSchema,
  responsiblePersonChangedTriggerSchema,
  qrCodeUsedTriggerSchema,
  resourceReservedTriggerSchema,
  crmFormSubmittedTriggerSchema,
  customerMeetingRecordedTriggerSchema,
  returningCustomerTriggerSchema,
  timeBasedTriggerSchema,
  triggerConfigSchemas,
} from "./schemas"
import type {
  StageEntryContext,
  LeadCreatedContext,
  DealEventContext,
  MessageReceivedContext,
  TaskStatusChangedContext,
  TimeBasedContext,
  TimeBasedAutomationJob,
  ChatTimeoutJob,
  DealContext,
} from "./types"
import type { ActionType, TriggerType } from "@/lib/types/automation"
import type { JsonValue } from "@/lib/shared/json"
import type { AutomationRuleRecord } from "./types"
import { RULE_RUN_ORDER } from "./types"
import { emitEvent, LEAD_STATUS_CHANGED_EVENT, recordTimelineEvent } from "../events"
import type { z } from "zod"
import { logger } from "../logger"
import { TimelineEntityType } from "@/lib/shared/prisma-enums"
import { isAutomationDepthExceeded, readAutomationDepth, runInAutomationChain } from "./chain"
import { acquireAutomationRuleGuard, acquireOnceLock } from "./guard"
import {
  LEAD_SUPPORTED_ACTION_TYPES,
  runLeadCreatedEntityAutomations,
  runLeadStatusChangedAutomations,
} from "./lead-runner"
import { moveDealToStage } from "@/lib/server/services/deal/deal-transition"
import { DealStatus } from "@/lib/server/services/deal/deal.enums"
import type { Deal } from "@prisma/client"

const TIMELINE_ENTITY_DEAL = "deal"
const CONVERSATION_EMAIL_TRIGGERS = {
  "email.opened": "email_opened",
  "email.link_clicked": "email_link_clicked",
  "email.inbound": "incoming_email",
  "email.outbound_sent": "outgoing_email_sent",
} as const
const DOCUMENT_EVENT_TRIGGERS = {
  "document.sender_signed": "document_sender_signed",
  "document.recipient_signed": "document_recipient_signed",
  "document.all_signed": "document_all_signed",
  "document.viewed": "document_viewed",
  "document.created": "document_created",
} as const
const PAYMENT_EVENT_TRIGGERS = {
  "payment.invoice_paid": "invoice_payment_paid",
  "payment.order_paid": "order_payment_paid",
  "payment.link_paid": "payment_link_paid",
} as const
const DELIVERY_EVENT_TRIGGERS = {
  "delivery.status_changed": "order_delivery_delivered",
  "delivery.order_delivered": "order_delivery_delivered",
} as const
const OTHER_EVENT_TRIGGERS = {
  "qr_code.used": "qr_code_used",
  "resource.reserved": "resource_reserved",
  "crm_form.submitted": "crm_form_submitted",
  "customer_meeting.recorded": "customer_meeting_recorded",
  "customer.returning": "returning_customer",
} as const

type OtherSignalTriggerType = (typeof OTHER_EVENT_TRIGGERS)[keyof typeof OTHER_EVENT_TRIGGERS]

/**
 * Mijoz muloqoti (xabar/email/qo'ng'iroq/chat) triggerlari bitimni faqat OLDINGA
 * (bosqich tartibi bo'yicha) siljitadi — mijoz yozganda bitim orqaga qaytmasligi kerak.
 */
const FORWARD_ONLY_TRIGGER_TYPES: ReadonlySet<string> = new Set([
  "message_received",
  "first_message_received",
  "customer_message_keyword",
  "incoming_email",
  "email_opened",
  "email_link_clicked",
  "outgoing_email_sent",
  "call_inbound",
  "call_outbound",
  "call_missed",
  "chat_accepted",
  "chat_accept_timeout",
])
const CLOSED_DEAL_STATUSES: ReadonlySet<string> = new Set(["won", "lost", "closed"])
const TIME_BASED_EXECUTION_LOCK_TTL_SECONDS = 7 * 24 * 60 * 60

function toIsoString(value: Date | string | null | undefined): string | null {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

const toSharedJsonValue = (value: unknown): JsonValue => value as JsonValue
const toAutomationRuleRecord = (rule: {
  id: string
  workspaceId: string
  pipelineId: string | null
  stageId: string | null
  triggerType: string
  triggerConfigJson: unknown
  kind?: string
  conditionJson?: unknown
  runTimingJson?: unknown
  enabled: boolean
}): AutomationRuleRecord => ({
  id: rule.id,
  workspaceId: rule.workspaceId,
  pipelineId: rule.pipelineId,
  stageId: rule.stageId,
  triggerType: rule.triggerType,
  triggerConfigJson: toSharedJsonValue(rule.triggerConfigJson),
  kind: rule.kind ?? "rule",
  conditionJson: rule.conditionJson === undefined || rule.conditionJson === null ? null : toSharedJsonValue(rule.conditionJson),
  runTimingJson: rule.runTimingJson === undefined || rule.runTimingJson === null ? null : toSharedJsonValue(rule.runTimingJson),
  enabled: rule.enabled,
})

export function validateTriggerConfig(triggerType: TriggerType, config: JsonValue) {
  return triggerConfigSchemas[triggerType].safeParse(config)
}

function extractStageIdFromPayload(payload?: Record<string, unknown>): string | null {
  if (!payload) return null
  const maybeToStage = "toStageId" in payload ? payload.toStageId : null
  if (typeof maybeToStage === "string" && maybeToStage.length > 0) return maybeToStage
  const maybeStage = "stageId" in payload ? payload.stageId : null
  if (typeof maybeStage === "string" && maybeStage.length > 0) return maybeStage
  return null
}

function extractConversationIdFromEvent(event: AppEvent): string | null {
  const payloadConversationId =
    event.payload && "conversationId" in event.payload ? event.payload.conversationId : null
  if (typeof payloadConversationId === "string" && payloadConversationId.length > 0) {
    return payloadConversationId
  }

  return event.entityType === "conversation" && event.entityId ? event.entityId : null
}

function extractDealIdFromEvent(event: AppEvent): string | null {
  const payloadDealId = event.payload && "dealId" in event.payload ? event.payload.dealId : null
  if (typeof payloadDealId === "string" && payloadDealId.length > 0) return payloadDealId
  return event.entityType === TIMELINE_ENTITY_DEAL && event.entityId ? event.entityId : null
}

function extractMessageTextFromPayload(payload?: Record<string, unknown>): string {
  if (!payload) return ""
  const candidateKeys = ["text", "messageText", "preview", "body", "content"]
  for (const key of candidateKeys) {
    const value = payload[key]
    if (typeof value === "string" && value.length > 0) return value
  }
  return ""
}

function extractLeadIdFromEvent(event: AppEvent): string | null {
  if (typeof event.payload?.leadId === "string" && event.payload.leadId.length > 0) return event.payload.leadId
  return event.entityType === TimelineEntityType.lead && event.entityId ? event.entityId : null
}

export async function handleAutomationsForEvent(event: AppEvent) {
  // Rekursiya himoyasi (S3): robotlar zanjiri AUTOMATION_MAX_DEPTH ga yetsa eventni tashlab yuboramiz.
  if (isAutomationDepthExceeded(event.payload)) {
    logger.warn(
      {
        event: event.name,
        workspaceId: event.workspaceId,
        entityId: event.entityId,
        depth: readAutomationDepth(event.payload),
        originRuleId: event.payload?.originRuleId ?? null,
      },
      "[automation] chain depth limit reached, event ignored"
    )
    return
  }
  const automationDepth = readAutomationDepth(event.payload)

  if (event.name === "deal.stage_changed") {
    const toStageId = extractStageIdFromPayload(event.payload)
    if (!toStageId || !event.entityId) return

    await scheduleTimeBasedRules({
      workspaceId: event.workspaceId,
      dealId: event.entityId,
      stageId: toStageId,
      automationDepth,
    })
    await runStageEntryAutomations({ workspaceId: event.workspaceId, dealId: event.entityId, stageId: toStageId, event })
    return
  }

  if (event.name === "deal.created") {
    if (!event.entityId) return
    const createdStageId = extractStageIdFromPayload(event.payload)
    if (createdStageId) {
      await scheduleTimeBasedRules({
        workspaceId: event.workspaceId,
        dealId: event.entityId,
        stageId: createdStageId,
        automationDepth,
      })
      await runStageEntryAutomations({
        workspaceId: event.workspaceId,
        dealId: event.entityId,
        stageId: createdStageId,
        event,
      })
    }
    await runLeadCreatedAutomations({ workspaceId: event.workspaceId, dealId: event.entityId, event })
    return
  }

  if (event.name === "lead.created") {
    const leadId = extractLeadIdFromEvent(event)
    if (leadId) {
      await runLeadCreatedEntityAutomations({ workspaceId: event.workspaceId, leadId, event })
    }
    return
  }

  if (event.name === LEAD_STATUS_CHANGED_EVENT) {
    const leadId = extractLeadIdFromEvent(event)
    if (leadId) {
      await runLeadStatusChangedAutomations({ workspaceId: event.workspaceId, leadId, event })
    }
    return
  }

  if (event.name === "deal.field_changed") {
    const dealId = extractDealIdFromEvent(event)
    if (!dealId) return
    await runItemFieldChangedAutomations({ workspaceId: event.workspaceId, dealId, event })
  }

  if (event.name === "deal.owner_changed") {
    const dealId = extractDealIdFromEvent(event)
    if (!dealId) return
    await runResponsiblePersonChangedAutomations({ workspaceId: event.workspaceId, dealId, event })
  }

  if (event.name === "message.received") {
    const conversationId = extractConversationIdFromEvent(event)
    if (!conversationId) return
    await runMessageReceivedAutomations({ workspaceId: event.workspaceId, conversationId, event })
    if (typeof event.payload?.channel === "string" && event.payload.channel.toLowerCase() === "email") {
      await runEmailConversationAutomations({
        workspaceId: event.workspaceId,
        conversationId,
        event,
        triggerType: "incoming_email",
      })
    }
  }

  if (event.name === "call.inbound" || event.name === "call.outbound" || event.name === "call.missed") {
    const conversationId = extractConversationIdFromEvent(event)
    if (!conversationId) return
    await runCallAutomations({ workspaceId: event.workspaceId, conversationId, event })
  }

  if (event.name === "feedback_form.submitted") {
    const dealId = extractDealIdFromEvent(event)
    if (!dealId) return
    await runDealEventAutomations({
      workspaceId: event.workspaceId,
      dealId,
      event,
      triggerType: "feedback_form_submitted",
      schema: feedbackFormSubmittedTriggerSchema,
    })
  }

  // "chat.accept_timeout" (60 daqiqalik SLA) bu yerda ushlanmaydi: qoidalar o'z daqiqasi bo'yicha ishlaydi (enqueueDueChatTimeouts).
  if (event.name === "chat.accepted") {
    const conversationId = extractConversationIdFromEvent(event)
    if (!conversationId) return
    await runChatAcceptedAutomations({ workspaceId: event.workspaceId, conversationId, event })
  }

  if (event.name in CONVERSATION_EMAIL_TRIGGERS) {
    const triggerType = CONVERSATION_EMAIL_TRIGGERS[event.name as keyof typeof CONVERSATION_EMAIL_TRIGGERS]
    const conversationId = extractConversationIdFromEvent(event)
    if (conversationId) {
      await runEmailConversationAutomations({ workspaceId: event.workspaceId, conversationId, event, triggerType })
      return
    }

    const dealId = extractDealIdFromEvent(event)
    if (!dealId) return
    await runDealEventAutomations({
      workspaceId: event.workspaceId,
      dealId,
      event,
      triggerType,
      schema: emailActivityTriggerSchema,
    })
  }

  if (event.name === "task.status_changed") {
    const taskId =
      typeof event.payload?.taskId === "string" && event.payload.taskId.length > 0
        ? event.payload.taskId
        : event.entityType === "task"
          ? event.entityId
          : null
    if (!taskId) return
    await runTaskStatusChangedAutomations({ workspaceId: event.workspaceId, taskId, event })
  }

  if (event.name in DOCUMENT_EVENT_TRIGGERS) {
    const triggerType = DOCUMENT_EVENT_TRIGGERS[event.name as keyof typeof DOCUMENT_EVENT_TRIGGERS]
    await runDocumentAutomations({ workspaceId: event.workspaceId, event, triggerType })
  }

  if (event.name in PAYMENT_EVENT_TRIGGERS) {
    const triggerType = PAYMENT_EVENT_TRIGGERS[event.name as keyof typeof PAYMENT_EVENT_TRIGGERS]
    await runPaymentAutomations({ workspaceId: event.workspaceId, event, triggerType })
  }

  if (event.name in DELIVERY_EVENT_TRIGGERS) {
    const triggerType = DELIVERY_EVENT_TRIGGERS[event.name as keyof typeof DELIVERY_EVENT_TRIGGERS]
    await runDeliveryAutomations({ workspaceId: event.workspaceId, event, triggerType })
  }

  if (event.name in OTHER_EVENT_TRIGGERS) {
    const triggerType = OTHER_EVENT_TRIGGERS[event.name as keyof typeof OTHER_EVENT_TRIGGERS]
    await runOtherSignalAutomations({ workspaceId: event.workspaceId, event, triggerType })
  }
}

function isDealClosed(deal: DealContext): boolean {
  return Boolean(deal.closedAt) || (typeof deal.status === "string" && CLOSED_DEAL_STATUSES.has(deal.status))
}

/**
 * "Trigger" turidagi qoida: bitimni rule.stageId bosqichiga o'tkazadi.
 * Xavfsizlik qoidalari (S2):
 *  - faqat bitimning joriy voronkasidagi bosqichga (boshqa voronkadan bitim tortib olinmaydi);
 *  - yopilgan (won/lost) yoki o'chirilgan bitimlar avtomatik ko'chirilmaydi;
 *  - mijoz muloqoti triggerlari faqat oldinga (stage.order bo'yicha) siljitadi.
 */
async function executeStageMoveTrigger(rule: AutomationRuleRecord, deal: DealContext): Promise<void> {
  if (!rule.stageId || deal.stageId === rule.stageId) return
  if (isDealClosed(deal)) return

  const stages = await prisma.stage.findMany({
    where: {
      workspaceId: rule.workspaceId,
      id: { in: [rule.stageId, deal.stageId] },
    },
    select: { id: true, pipelineId: true, order: true, stageType: true, deletedAt: true },
  })
  const target = stages.find((stage) => stage.id === rule.stageId && stage.deletedAt === null)
  const current = stages.find((stage) => stage.id === deal.stageId)
  if (!target) return
  if (target.pipelineId !== deal.pipelineId) return
  if (current && current.stageType !== "normal") return
  if (FORWARD_ONLY_TRIGGER_TYPES.has(rule.triggerType) && current && target.order <= current.order) return

  // Parallel o'zgarish (bitim allaqachon boshqa bosqichga o'tgan) — hech narsa qilmaymiz.
  const move = await moveDealToStage({
    workspaceId: deal.workspaceId,
    dealId: deal.id,
    stageId: target.id,
    expectedStageId: deal.stageId,
  })
  if (!move) return

  await recordTimelineEvent({
    workspaceId: deal.workspaceId,
    entityType: TIMELINE_ENTITY_DEAL,
    entityId: deal.id,
    type: "automation.trigger_stage_moved",
    payload: {
      ruleId: rule.id,
      triggerType: rule.triggerType,
      ...move,
      via: "automation_trigger",
    },
  })

  await emitEvent({
    name: "deal.stage_changed",
    workspaceId: deal.workspaceId,
    entityType: TIMELINE_ENTITY_DEAL,
    entityId: deal.id,
    payload: { ...move, via: "automation_trigger", ruleId: rule.id },
  })
}

async function executeRuleOrTrigger(
  rule: AutomationRuleRecord,
  actions: Array<{
    id: string
    workspaceId: string
    ruleId: string
    type: string
    configJson: JsonValue
    order: number
  }>,
  context: Parameters<typeof runActionsSequentially>[1]
) {
  // O'chirilgan bitimlar uchun robotlar ishlamaydi.
  if (context.deal.deletedAt) return
  // Voronkaga bog'langan qoida faqat o'sha voronkadagi bitimlar uchun ishlaydi (S2).
  if (rule.pipelineId && rule.pipelineId !== context.deal.pipelineId) return

  let deal = context.deal
  if (rule.kind !== "trigger") {
    // Ustundagi robot faqat shu ustundagi bitimlar uchun; triggerda bosqich tanlangan bo'lsa, u ustun turadi.
    if (rule.stageId && !hasOwnTriggerStage(rule.triggerConfigJson) && rule.stageId !== deal.stageId) return
    // Shu event bo'yicha oldingi robot bitimni o'zgartirgan bo'lishi mumkin. Ustun event paytidagidek
    // qoladi: bitim ko'chirilgan bo'lsa ham, shu ustunning keyingi robotlari ishlaydi.
    const { stageId, pipelineId, stageChangedAt } = deal
    deal = { ...(await reloadDealContext(deal)), stageId, pipelineId, stageChangedAt }
    if (deal.deletedAt) return
  }
  if (!shouldRunAutomationForDeal(rule.conditionJson, deal)) return

  const triggerPayload = context.ctx.event.payload
  const depth = readAutomationDepth(triggerPayload)
  if (!(await acquireAutomationRuleGuard({ ruleId: rule.id, entityId: deal.id, depth }))) return

  await runInAutomationChain({ triggerPayload, ruleId: rule.id }, async () => {
    if (rule.kind === "trigger") {
      await executeStageMoveTrigger(rule, deal)
      return
    }

    await runActionsSequentially(actions, { ...context, deal })
  })
}

function hasOwnTriggerStage(config: JsonValue): boolean {
  return typeof config === "object" && config !== null && !Array.isArray(config) && Boolean(config.stageId)
}

/** Robot o'zi yaratgan bitimda qayta ishlasa, bir ustunda nusxalar ketma-ket ko'payadi. */
function isDealCreatedByRule(event: AppEvent, ruleId: string): boolean {
  return event.name === "deal.created" && (event.payload?.ruleId === ruleId || event.payload?.originRuleId === ruleId)
}

async function runStageEntryAutomations(ctx: StageEntryContext) {
  const deal = await prisma.deal.findFirst({ where: { id: ctx.dealId, workspaceId: ctx.workspaceId } })
  if (!deal) return

  const rules = await prisma.automationRule.findMany({
    where: { workspaceId: ctx.workspaceId, enabled: true, triggerType: "stage_entry" },
    include: { actions: { orderBy: { order: "asc" } } },
    orderBy: RULE_RUN_ORDER,
  })

  for (const rule of rules) {
    const parsedTrigger = stageEntryTriggerSchema.safeParse(rule.triggerConfigJson)
    if (!parsedTrigger.success || parsedTrigger.data.stageId !== ctx.stageId) continue
    if (isDealCreatedByRule(ctx.event, rule.id)) continue
    const actions = rule.actions.map((action) => ({
      ...action,
      configJson: toSharedJsonValue(action.configJson),
    }))

    const typedRule = toAutomationRuleRecord(rule)
    await executeRuleOrTrigger(typedRule, actions, {
      ctx,
      rule: typedRule,
      deal: buildDealContext(deal),
    })
  }
}

async function runLeadCreatedAutomations(ctx: LeadCreatedContext) {
  const deal = await prisma.deal.findFirst({ where: { id: ctx.dealId, workspaceId: ctx.workspaceId } })
  if (!deal) return

  const rules = await prisma.automationRule.findMany({
    where: { workspaceId: ctx.workspaceId, enabled: true, triggerType: "lead_created" },
    include: { actions: { orderBy: { order: "asc" } } },
    orderBy: RULE_RUN_ORDER,
  })

  for (const rule of rules) {
    const parsedTrigger = leadCreatedTriggerSchema.safeParse(rule.triggerConfigJson)
    if (!parsedTrigger.success) continue
    if (isDealCreatedByRule(ctx.event, rule.id)) continue
    if (parsedTrigger.data.pipelineId && parsedTrigger.data.pipelineId !== deal.pipelineId) continue
    if (parsedTrigger.data.stageId && parsedTrigger.data.stageId !== deal.stageId) continue
    // Umumiy qoidaning kutishgacha bo'lgan bu amallari lid yaratilganda bajarilgan — konvertatsiyada takrorlanmaydi.
    const ranOnLead =
      Boolean(deal.leadId) &&
      !(parsedTrigger.data.pipelineId || parsedTrigger.data.stageId || rule.pipelineId || rule.stageId) &&
      !rule.conditionJson
    const delayIndex = rule.actions.findIndex((action) => action.type === "wait_delay")
    const actions = rule.actions
      .filter((action, index) => {
        const isBeforeDelay = delayIndex === -1 || index < delayIndex
        return !(ranOnLead && isBeforeDelay && LEAD_SUPPORTED_ACTION_TYPES.has(action.type as ActionType))
      })
      .map((action) => ({
        ...action,
        configJson: toSharedJsonValue(action.configJson),
      }))

    const typedRule = toAutomationRuleRecord(rule)
    await executeRuleOrTrigger(typedRule, actions, {
      ctx,
      rule: typedRule,
      deal: buildDealContext(deal),
    })
  }
}

function readScalarPayloadValue(event: AppEvent, key: string): string | number | boolean | null | undefined {
  const value = event.payload?.[key]
  if (value === null) return null
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value
  return undefined
}

/** Forma qiymatni matn sifatida saqlaydi, event esa raqam olib kelishi mumkin. Bo'sh maydon — istalgan qiymat. */
function optionalScalarMatches(
  expected: string | number | boolean | null | undefined,
  actual: string | number | boolean | null | undefined
): boolean {
  if (expected === undefined || expected === "") return true
  if (expected === null || actual === null || actual === undefined) return expected === actual
  return String(expected) === String(actual)
}

async function runItemFieldChangedAutomations(ctx: DealEventContext) {
  const deal = await prisma.deal.findFirst({ where: { id: ctx.dealId, workspaceId: ctx.workspaceId } })
  if (!deal) return

  const field = readScalarPayloadValue(ctx.event, "field")
  if (typeof field !== "string" || field.length === 0) return

  const from = readScalarPayloadValue(ctx.event, "from")
  const to = readScalarPayloadValue(ctx.event, "to")
  const rules = await prisma.automationRule.findMany({
    where: { workspaceId: ctx.workspaceId, enabled: true, triggerType: "item_field_changed" },
    include: { actions: { orderBy: { order: "asc" } } },
    orderBy: RULE_RUN_ORDER,
  })

  for (const rule of rules) {
    const parsedTrigger = itemFieldChangedTriggerSchema.safeParse(rule.triggerConfigJson)
    if (!parsedTrigger.success) continue
    if (parsedTrigger.data.field !== field) continue
    if (!optionalScalarMatches(parsedTrigger.data.from, from)) continue
    if (!optionalScalarMatches(parsedTrigger.data.to, to)) continue

    const typedRule = toAutomationRuleRecord(rule)
    const actions = rule.actions.map((action) => ({
      ...action,
      configJson: toSharedJsonValue(action.configJson),
    }))

    await executeRuleOrTrigger(typedRule, actions, {
      ctx,
      rule: typedRule,
      deal: buildDealContext(deal),
    })
  }
}

async function runResponsiblePersonChangedAutomations(ctx: DealEventContext) {
  const deal = await prisma.deal.findFirst({ where: { id: ctx.dealId, workspaceId: ctx.workspaceId } })
  if (!deal) return

  const fromUserId = readScalarPayloadValue(ctx.event, "fromUserId")
  const toUserId = readScalarPayloadValue(ctx.event, "toUserId")
  const rules = await prisma.automationRule.findMany({
    where: { workspaceId: ctx.workspaceId, enabled: true, triggerType: "responsible_person_changed" },
    include: { actions: { orderBy: { order: "asc" } } },
    orderBy: RULE_RUN_ORDER,
  })

  for (const rule of rules) {
    const parsedTrigger = responsiblePersonChangedTriggerSchema.safeParse(rule.triggerConfigJson)
    if (!parsedTrigger.success) continue
    if (!optionalScalarMatches(parsedTrigger.data.fromUserId, typeof fromUserId === "string" ? fromUserId : null)) continue
    if (!optionalScalarMatches(parsedTrigger.data.toUserId, typeof toUserId === "string" ? toUserId : null)) continue

    const typedRule = toAutomationRuleRecord(rule)
    const actions = rule.actions.map((action) => ({
      ...action,
      configJson: toSharedJsonValue(action.configJson),
    }))

    await executeRuleOrTrigger(typedRule, actions, {
      ctx,
      rule: typedRule,
      deal: buildDealContext(deal),
    })
  }
}

async function runDealEventAutomations(input: {
  workspaceId: string
  dealId: string
  event: AppEvent
  triggerType: TriggerType
  schema: typeof feedbackFormSubmittedTriggerSchema | typeof emailActivityTriggerSchema
}) {
  const deal = await prisma.deal.findFirst({ where: { id: input.dealId, workspaceId: input.workspaceId } })
  if (!deal) return

  const rules = await prisma.automationRule.findMany({
    where: { workspaceId: input.workspaceId, enabled: true, triggerType: input.triggerType },
    include: { actions: { orderBy: { order: "asc" } } },
    orderBy: RULE_RUN_ORDER,
  })

  const ctx: DealEventContext = {
    workspaceId: input.workspaceId,
    dealId: input.dealId,
    event: input.event,
  }

  for (const rule of rules) {
    const parsedTrigger = input.schema.safeParse(rule.triggerConfigJson)
    if (!parsedTrigger.success) continue
    if (parsedTrigger.data.pipelineId && parsedTrigger.data.pipelineId !== deal.pipelineId) continue
    if (parsedTrigger.data.stageId && parsedTrigger.data.stageId !== deal.stageId) continue
    if (parsedTrigger.data.assignedUserId && parsedTrigger.data.assignedUserId !== deal.ownerId) continue

    const typedRule = toAutomationRuleRecord(rule)
    const actions = rule.actions.map((action) => ({
      ...action,
      configJson: toSharedJsonValue(action.configJson),
    }))

    await executeRuleOrTrigger(typedRule, actions, {
      ctx,
      rule: typedRule,
      deal: buildDealContext(deal),
    })
  }
}

function keywordMatches(input: {
  keywords: string[]
  matchMode: "any" | "all"
  caseSensitive: boolean
  text: string
}): boolean {
  if (input.keywords.length === 0) return false
  const haystack = input.caseSensitive ? input.text : input.text.toLowerCase()
  const needles = input.caseSensitive ? input.keywords : input.keywords.map((keyword) => keyword.toLowerCase())
  return input.matchMode === "all"
    ? needles.every((keyword) => haystack.includes(keyword))
    : needles.some((keyword) => haystack.includes(keyword))
}

async function resolveMessageText(ctx: MessageReceivedContext): Promise<string> {
  const payloadText = extractMessageTextFromPayload(ctx.event.payload)
  if (payloadText.length > 0) return payloadText

  const messageId = typeof ctx.event.payload?.messageId === "string" ? ctx.event.payload.messageId : null
  if (messageId) {
    const message = await prisma.message.findFirst({
      where: { id: messageId, workspaceId: ctx.workspaceId, conversationId: ctx.conversationId },
      select: { text: true },
    })
    if (message?.text) return message.text
  }

  const latestInbound = await prisma.message.findFirst({
    where: { workspaceId: ctx.workspaceId, conversationId: ctx.conversationId, direction: "in" },
    orderBy: { createdAt: "desc" },
    select: { text: true },
  })

  return latestInbound?.text ?? ""
}

function normalizeChannelName(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null
  const normalized = value.trim().toLowerCase()
  return normalized.length > 0 ? normalized : null
}

/**
 * Suhbatning bitimi. Kiruvchi kanallar va Utel dealId yozmaydi, shuning uchun
 * qo'lda bog'lanmagan suhbatda kontaktning oxirgi ochiq bitimi olinadi.
 */
async function resolveConversationDeal(conversation: {
  workspaceId: string
  dealId: string | null
  contactId: string | null
  deal: Deal | null
}): Promise<Deal | null> {
  if (conversation.dealId || !conversation.contactId) return conversation.deal
  return prisma.deal.findFirst({
    where: {
      workspaceId: conversation.workspaceId,
      contactId: conversation.contactId,
      status: DealStatus.OPEN,
      deletedAt: null,
    },
    orderBy: { createdAt: "desc" },
  })
}

async function runMessageReceivedAutomations(ctx: MessageReceivedContext) {
  const conversation = await prisma.conversation.findFirst({
    where: { id: ctx.conversationId, workspaceId: ctx.workspaceId },
    include: { deal: true, channelAccount: { select: { provider: true } } },
  })
  const deal = conversation && (await resolveConversationDeal(conversation))
  if (!conversation || !deal) return

  // Kanal: event payload'idagi provider yoki suhbat kanali (telegram/whatsapp/instagram ...).
  const eventChannel =
    normalizeChannelName(typeof ctx.event.payload?.channel === "string" ? ctx.event.payload.channel : null) ??
    normalizeChannelName(conversation.channelAccount?.provider ?? null)

  const rules = await prisma.automationRule.findMany({
    where: {
      workspaceId: ctx.workspaceId,
      enabled: true,
      triggerType: { in: ["message_received", "first_message_received", "customer_message_keyword"] },
    },
    include: { actions: { orderBy: { order: "asc" } } },
    orderBy: RULE_RUN_ORDER,
  })

  const messageText = await resolveMessageText(ctx)

  for (const rule of rules) {
    const parsedTrigger =
      rule.triggerType === "first_message_received"
        ? firstMessageReceivedTriggerSchema.safeParse(rule.triggerConfigJson)
        : rule.triggerType === "customer_message_keyword"
          ? customerMessageKeywordTriggerSchema.safeParse(rule.triggerConfigJson)
          : messageReceivedTriggerSchema.safeParse(rule.triggerConfigJson)
    if (!parsedTrigger.success) continue
    if (parsedTrigger.data.conversationId && parsedTrigger.data.conversationId !== ctx.conversationId) continue
    const configuredChannel = normalizeChannelName(parsedTrigger.data.channel ?? null)
    if (configuredChannel && configuredChannel !== "any" && configuredChannel !== eventChannel) continue
    if (rule.triggerType === "first_message_received") {
      const firstConfig = firstMessageReceivedTriggerSchema.parse(parsedTrigger.data)
      // onlyFirst=true: bitim ochilgandan keyingi birinchi mijoz xabari (undan oldingi xabarlarda ko'chiriladigan
      // bitim yo'q edi). onlyFirst=false: bitim joriy bosqichga kirgandan keyingi birinchi mijoz xabari.
      const countFrom = firstConfig.onlyFirst ? deal.createdAt : (deal.stageChangedAt ?? deal.createdAt)
      const inbound = { workspaceId: ctx.workspaceId, conversationId: ctx.conversationId, direction: "in" as const }
      const messageId = typeof ctx.event.payload?.messageId === "string" ? ctx.event.payload.messageId : null
      const message = messageId
        ? await prisma.message.findFirst({ where: { ...inbound, id: messageId }, select: { id: true, createdAt: true } })
        : null
      // Bitimdan (bosqichdan) oldin yozilgan, lekin kechroq ishlangan xabar sanalmaydi: aks holda qoida ikki marta ishlardi.
      if (message && message.createdAt < countFrom) continue
      // Mijoz ketma-ket ikki xabar yozsa, worker birinchisini ishlaguncha ikkalasi ham saqlangan bo'ladi:
      // shuning uchun faqat shu xabardan oldingilari sanaladi.
      const previousCount = await prisma.message.count({
        where: {
          ...inbound,
          createdAt: { gte: countFrom },
          ...(message
            ? {
                OR: [
                  { createdAt: { lt: message.createdAt } },
                  { createdAt: message.createdAt, id: { lt: message.id } },
                ],
              }
            : {}),
        },
      })
      if (previousCount > (message ? 0 : 1)) continue
    }
    if (rule.triggerType === "customer_message_keyword") {
      const keywordConfig = customerMessageKeywordTriggerSchema.parse(parsedTrigger.data)
      if (!keywordMatches({ ...keywordConfig, text: messageText })) continue
    }
    const typedRule = toAutomationRuleRecord(rule)
    const actions = rule.actions.map((action) => ({
      ...action,
      configJson: toSharedJsonValue(action.configJson),
    }))

    await executeRuleOrTrigger(typedRule, actions, {
      ctx,
      rule: typedRule,
      deal: buildDealContext(deal),
    })
  }
}

async function runChatAcceptedAutomations(input: MessageReceivedContext) {
  const conversation = await prisma.conversation.findFirst({
    where: { id: input.conversationId, workspaceId: input.workspaceId },
    include: { deal: true },
  })
  const deal = conversation && (await resolveConversationDeal(conversation))
  if (!conversation || !deal) return

  const rules = await prisma.automationRule.findMany({
    where: { workspaceId: input.workspaceId, enabled: true, triggerType: "chat_accepted" },
    include: { actions: { orderBy: { order: "asc" } } },
    orderBy: RULE_RUN_ORDER,
  })

  for (const rule of rules) {
    const parsedTrigger = chatAcceptedTriggerSchema.safeParse(rule.triggerConfigJson)
    if (!parsedTrigger.success) continue
    if (parsedTrigger.data.conversationId && parsedTrigger.data.conversationId !== input.conversationId) continue
    if (parsedTrigger.data.assignedUserId && parsedTrigger.data.assignedUserId !== conversation.assignedUserId) continue

    const typedRule = toAutomationRuleRecord(rule)
    const actions = rule.actions.map((action) => ({
      ...action,
      configJson: toSharedJsonValue(action.configJson),
    }))

    await executeRuleOrTrigger(typedRule, actions, {
      ctx: input,
      rule: typedRule,
      deal: buildDealContext(deal),
    })
  }
}

/** enqueueDueChatTimeouts navbatga qo'ygan job: navbat kutilguncha javob berilgan bo'lsa, qoida ishlamaydi. */
async function processChatTimeout(job: ChatTimeoutJob) {
  const [rule, conversation] = await Promise.all([
    prisma.automationRule.findFirst({
      where: { id: job.ruleId, workspaceId: job.workspaceId, enabled: true, triggerType: "chat_accept_timeout" },
      include: { actions: { orderBy: { order: "asc" } } },
    }),
    prisma.conversation.findFirst({
      where: { id: job.conversationId, workspaceId: job.workspaceId, slaBreachAt: new Date(job.slaBreachAt) },
      include: { deal: true },
    }),
  ])
  const deal = conversation && (await resolveConversationDeal(conversation))
  if (!rule || !conversation || !deal) return

  const typedRule = toAutomationRuleRecord(rule)
  const actions = rule.actions.map((action) => ({
    ...action,
    configJson: toSharedJsonValue(action.configJson),
  }))

  await executeRuleOrTrigger(typedRule, actions, {
    ctx: {
      workspaceId: job.workspaceId,
      conversationId: conversation.id,
      event: {
        name: "chat.accept_timeout",
        workspaceId: job.workspaceId,
        entityType: TimelineEntityType.conversation,
        entityId: conversation.id,
        payload: { conversationId: conversation.id, assignedUserId: conversation.assignedUserId, dealId: deal.id },
      },
    },
    rule: typedRule,
    deal: buildDealContext(deal),
  })
}

async function runEmailConversationAutomations(input: {
  workspaceId: string
  conversationId: string
  event: AppEvent
  triggerType: TriggerType
}) {
  const conversation = await prisma.conversation.findFirst({
    where: { id: input.conversationId, workspaceId: input.workspaceId },
    include: { deal: true },
  })
  const deal = conversation && (await resolveConversationDeal(conversation))
  if (!deal) return

  const rules = await prisma.automationRule.findMany({
    where: { workspaceId: input.workspaceId, enabled: true, triggerType: input.triggerType },
    include: { actions: { orderBy: { order: "asc" } } },
    orderBy: RULE_RUN_ORDER,
  })

  for (const rule of rules) {
    const parsedTrigger = emailActivityTriggerSchema.safeParse(rule.triggerConfigJson)
    if (!parsedTrigger.success) continue
    if (parsedTrigger.data.pipelineId && parsedTrigger.data.pipelineId !== deal.pipelineId) continue
    if (parsedTrigger.data.stageId && parsedTrigger.data.stageId !== deal.stageId) continue
    if (parsedTrigger.data.assignedUserId && parsedTrigger.data.assignedUserId !== deal.ownerId) continue
    if (parsedTrigger.data.conversationId && parsedTrigger.data.conversationId !== input.conversationId) continue

    const typedRule = toAutomationRuleRecord(rule)
    const actions = rule.actions.map((action) => ({
      ...action,
      configJson: toSharedJsonValue(action.configJson),
    }))

    await executeRuleOrTrigger(typedRule, actions, {
      ctx: { workspaceId: input.workspaceId, conversationId: input.conversationId, event: input.event },
      rule: typedRule,
      deal: buildDealContext(deal),
    })
  }
}

async function runCallAutomations(ctx: MessageReceivedContext) {
  const conversation = await prisma.conversation.findFirst({
    where: { id: ctx.conversationId, workspaceId: ctx.workspaceId },
    include: { deal: true },
  })
  const deal = conversation && (await resolveConversationDeal(conversation))
  if (!deal) return

  const triggerType =
    ctx.event.name === "call.inbound"
      ? "call_inbound"
      : ctx.event.name === "call.outbound"
        ? "call_outbound"
        : "call_missed"

  const rules = await prisma.automationRule.findMany({
    where: { workspaceId: ctx.workspaceId, enabled: true, triggerType },
    include: { actions: { orderBy: { order: "asc" } } },
    orderBy: RULE_RUN_ORDER,
  })

  for (const rule of rules) {
    const parsedTrigger = callTriggerSchema.safeParse(rule.triggerConfigJson)
    if (!parsedTrigger.success) continue
    if (parsedTrigger.data.pipelineId && parsedTrigger.data.pipelineId !== deal.pipelineId) continue
    if (parsedTrigger.data.stageId && parsedTrigger.data.stageId !== deal.stageId) continue
    if (parsedTrigger.data.assignedUserId && parsedTrigger.data.assignedUserId !== deal.ownerId) continue

    const typedRule = toAutomationRuleRecord(rule)
    const actions = rule.actions.map((action) => ({
      ...action,
      configJson: toSharedJsonValue(action.configJson),
    }))

    await executeRuleOrTrigger(typedRule, actions, {
      ctx,
      rule: typedRule,
      deal: buildDealContext(deal),
    })
  }
}

function taskStatusMatches(input: {
  expectedStatus: "completed" | "reopened"
  eventPayload?: Record<string, unknown>
  task: {
    isDone: boolean
    type: string
    ownerId: string
    title: string | null
  }
  config: z.infer<typeof taskStatusChangedTriggerSchema>
}): boolean {
  const eventStatus = typeof input.eventPayload?.status === "string" ? input.eventPayload.status : null
  const actualStatus = eventStatus === "completed" || eventStatus === "reopened"
    ? eventStatus
    : input.task.isDone
      ? "completed"
      : "reopened"
  if (actualStatus !== input.expectedStatus) return false
  if (input.config.taskType && input.config.taskType !== input.task.type) return false
  if (input.config.ownerId && input.config.ownerId !== input.task.ownerId) return false
  if (input.config.titleContains) {
    const title = input.task.title?.toLowerCase() ?? ""
    if (!title.includes(input.config.titleContains.toLowerCase())) return false
  }
  return true
}

async function wasTaskCreatedByAutomation(input: {
  workspaceId: string
  taskId: string
  dealId: string
}): Promise<boolean> {
  const event = await prisma.timelineEvent.findFirst({
    where: {
      workspaceId: input.workspaceId,
      entityType: "task",
      entityId: input.taskId,
      type: "task.created",
    },
    orderBy: { createdAt: "desc" },
    select: { payloadJson: true },
  })
  const payload = event?.payloadJson
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return false
  return payload["via"] === "automation" && payload["dealId"] === input.dealId
}

async function runTaskStatusChangedAutomations(ctx: TaskStatusChangedContext) {
  const task = await prisma.task.findFirst({
    where: {
      id: ctx.taskId,
      workspaceId: ctx.workspaceId,
      deletedAt: null,
    },
    include: {
      deal: true,
    },
  })
  if (!task || !task.dealId || !task.deal) return

  const rules = await prisma.automationRule.findMany({
    where: { workspaceId: ctx.workspaceId, enabled: true, triggerType: "task_status_changed" },
    include: { actions: { orderBy: { order: "asc" } } },
    orderBy: RULE_RUN_ORDER,
  })

  for (const rule of rules) {
    const parsedTrigger = taskStatusChangedTriggerSchema.safeParse(rule.triggerConfigJson)
    if (!parsedTrigger.success) continue
    if (
      !taskStatusMatches({
        expectedStatus: parsedTrigger.data.status,
        eventPayload: ctx.event.payload,
        task,
        config: parsedTrigger.data,
      })
    ) {
      continue
    }
    if (parsedTrigger.data.onlyAutomationTasks) {
      const automationCreated = await wasTaskCreatedByAutomation({
        workspaceId: ctx.workspaceId,
        taskId: task.id,
        dealId: task.deal.id,
      })
      if (!automationCreated) continue
    }

    const typedRule = toAutomationRuleRecord(rule)
    const actions = rule.actions.map((action) => ({
      ...action,
      configJson: toSharedJsonValue(action.configJson),
    }))

    await executeRuleOrTrigger(typedRule, actions, {
      ctx,
      rule: typedRule,
      deal: buildDealContext(task.deal),
    })
  }
}

async function runDocumentAutomations(input: {
  workspaceId: string
  event: AppEvent
  triggerType: "document_sender_signed" | "document_recipient_signed" | "document_all_signed" | "document_viewed" | "document_created"
}) {
  const payloadDocumentId =
    typeof input.event.payload?.documentId === "string" && input.event.payload.documentId.length > 0
      ? input.event.payload.documentId
      : null
  const payloadDealId =
    typeof input.event.payload?.dealId === "string" && input.event.payload.dealId.length > 0
      ? input.event.payload.dealId
      : null
  const payloadTemplateId =
    typeof input.event.payload?.templateId === "string" && input.event.payload.templateId.length > 0
      ? input.event.payload.templateId
      : null

  const document = payloadDocumentId
    ? await prisma.crmDocument.findFirst({
        where: { id: payloadDocumentId, workspaceId: input.workspaceId },
        select: { id: true, dealId: true, templateId: true, createdByUserId: true },
      })
    : null
  const dealId = payloadDealId ?? document?.dealId ?? (input.event.entityType === TIMELINE_ENTITY_DEAL ? input.event.entityId : null)
  if (!dealId) return

  const deal = await prisma.deal.findFirst({ where: { id: dealId, workspaceId: input.workspaceId } })
  if (!deal) return

  const rules = await prisma.automationRule.findMany({
    where: { workspaceId: input.workspaceId, enabled: true, triggerType: input.triggerType },
    include: { actions: { orderBy: { order: "asc" } } },
    orderBy: RULE_RUN_ORDER,
  })

  const ctx: DealEventContext = {
    workspaceId: input.workspaceId,
    dealId,
    event: input.event,
  }

  for (const rule of rules) {
    const parsedTrigger = documentActivityTriggerSchema.safeParse(rule.triggerConfigJson)
    if (!parsedTrigger.success) continue
    if (parsedTrigger.data.documentId && parsedTrigger.data.documentId !== document?.id) continue
    if (parsedTrigger.data.templateId && parsedTrigger.data.templateId !== (document?.templateId ?? payloadTemplateId)) continue
    if (parsedTrigger.data.createdByUserId && parsedTrigger.data.createdByUserId !== document?.createdByUserId) continue

    const typedRule = toAutomationRuleRecord(rule)
    const actions = rule.actions.map((action) => ({
      ...action,
      configJson: toSharedJsonValue(action.configJson),
    }))

    await executeRuleOrTrigger(typedRule, actions, {
      ctx,
      rule: typedRule,
      deal: buildDealContext(deal),
    })
  }
}

async function runPaymentAutomations(input: {
  workspaceId: string
  event: AppEvent
  triggerType: "invoice_payment_paid" | "order_payment_paid" | "payment_link_paid"
}) {
  const payloadPaymentId =
    typeof input.event.payload?.paymentId === "string" && input.event.payload.paymentId.length > 0
      ? input.event.payload.paymentId
      : null
  const payloadPaymentLinkId =
    typeof input.event.payload?.paymentLinkId === "string" && input.event.payload.paymentLinkId.length > 0
      ? input.event.payload.paymentLinkId
      : null
  const payloadDealId =
    typeof input.event.payload?.dealId === "string" && input.event.payload.dealId.length > 0
      ? input.event.payload.dealId
      : null

  const payment = payloadPaymentId
    ? await prisma.crmPayment.findFirst({
        where: { id: payloadPaymentId, workspaceId: input.workspaceId },
        select: {
          id: true,
          dealId: true,
          paymentLinkId: true,
          sourceType: true,
          sourceId: true,
          amountCents: true,
          currency: true,
          provider: true,
        },
      })
    : null

  const paymentLink = payloadPaymentLinkId
    ? await prisma.crmPaymentLink.findFirst({
        where: { id: payloadPaymentLinkId, workspaceId: input.workspaceId },
        select: {
          id: true,
          dealId: true,
          sourceType: true,
          sourceId: true,
          amountCents: true,
          currency: true,
        },
      })
    : null

  const dealId = payloadDealId ?? payment?.dealId ?? paymentLink?.dealId ?? null
  if (!dealId) return

  const deal = await prisma.deal.findFirst({ where: { id: dealId, workspaceId: input.workspaceId } })
  if (!deal) return

  const rules = await prisma.automationRule.findMany({
    where: { workspaceId: input.workspaceId, enabled: true, triggerType: input.triggerType },
    include: { actions: { orderBy: { order: "asc" } } },
    orderBy: RULE_RUN_ORDER,
  })

  const ctx: DealEventContext = {
    workspaceId: input.workspaceId,
    dealId,
    event: input.event,
  }

  for (const rule of rules) {
    const parsedTrigger = paymentActivityTriggerSchema.safeParse(rule.triggerConfigJson)
    if (!parsedTrigger.success) continue
    if (parsedTrigger.data.paymentId && parsedTrigger.data.paymentId !== payment?.id) continue
    if (parsedTrigger.data.paymentLinkId && parsedTrigger.data.paymentLinkId !== (payment?.paymentLinkId ?? paymentLink?.id)) continue
    if (parsedTrigger.data.sourceId && parsedTrigger.data.sourceId !== (payment?.sourceId ?? paymentLink?.sourceId)) continue
    if (parsedTrigger.data.sourceType && parsedTrigger.data.sourceType !== (payment?.sourceType ?? paymentLink?.sourceType)) continue
    if (parsedTrigger.data.currency && parsedTrigger.data.currency !== (payment?.currency ?? paymentLink?.currency)) continue
    if (parsedTrigger.data.provider && parsedTrigger.data.provider !== payment?.provider) continue
    if (parsedTrigger.data.minAmountCents) {
      const amountCents = payment?.amountCents ?? paymentLink?.amountCents ?? 0
      if (amountCents < parsedTrigger.data.minAmountCents) continue
    }

    const typedRule = toAutomationRuleRecord(rule)
    const actions = rule.actions.map((action) => ({
      ...action,
      configJson: toSharedJsonValue(action.configJson),
    }))

    await executeRuleOrTrigger(typedRule, actions, {
      ctx,
      rule: typedRule,
      deal: buildDealContext(deal),
    })
  }
}

function readPayloadString(event: AppEvent, key: string): string | null {
  const value = event.payload?.[key]
  return typeof value === "string" && value.length > 0 ? value : null
}

function deliveryStatusFromEvent(event: AppEvent): string | null {
  return readPayloadString(event, "status") ?? (event.name === "delivery.order_delivered" ? "delivered" : null)
}

async function runDeliveryAutomations(input: {
  workspaceId: string
  event: AppEvent
  triggerType: "order_delivery_delivered"
}) {
  const dealId = readPayloadString(input.event, "dealId")
    ?? (input.event.entityType === TIMELINE_ENTITY_DEAL ? input.event.entityId : null)
  if (!dealId) return

  const status = deliveryStatusFromEvent(input.event)
  if (status !== "delivered") return

  const deal = await prisma.deal.findFirst({ where: { id: dealId, workspaceId: input.workspaceId } })
  if (!deal) return

  const rules = await prisma.automationRule.findMany({
    where: { workspaceId: input.workspaceId, enabled: true, triggerType: input.triggerType },
    include: { actions: { orderBy: { order: "asc" } } },
    orderBy: RULE_RUN_ORDER,
  })

  const ctx: DealEventContext = {
    workspaceId: input.workspaceId,
    dealId,
    event: input.event,
  }

  for (const rule of rules) {
    const parsedTrigger = deliveryActivityTriggerSchema.safeParse(rule.triggerConfigJson)
    if (!parsedTrigger.success) continue
    if (parsedTrigger.data.status !== status) continue
    if (parsedTrigger.data.deliveryId && parsedTrigger.data.deliveryId !== readPayloadString(input.event, "deliveryId")) continue
    if (parsedTrigger.data.sourceId && parsedTrigger.data.sourceId !== readPayloadString(input.event, "sourceId")) continue
    if (parsedTrigger.data.provider && parsedTrigger.data.provider !== readPayloadString(input.event, "provider")) continue
    if (parsedTrigger.data.deliveryService && parsedTrigger.data.deliveryService !== readPayloadString(input.event, "deliveryService")) continue
    if (parsedTrigger.data.trackingNumber && parsedTrigger.data.trackingNumber !== readPayloadString(input.event, "trackingNumber")) continue

    const typedRule = toAutomationRuleRecord(rule)
    const actions = rule.actions.map((action) => ({
      ...action,
      configJson: toSharedJsonValue(action.configJson),
    }))

    await executeRuleOrTrigger(typedRule, actions, {
      ctx,
      rule: typedRule,
      deal: buildDealContext(deal),
    })
  }
}

async function runOtherSignalAutomations(input: {
  workspaceId: string
  event: AppEvent
  triggerType: OtherSignalTriggerType
}) {
  const dealId = readPayloadString(input.event, "dealId")
    ?? (input.event.entityType === TIMELINE_ENTITY_DEAL ? input.event.entityId : null)
  if (!dealId) return

  const deal = await prisma.deal.findFirst({ where: { id: dealId, workspaceId: input.workspaceId, deletedAt: null } })
  if (!deal) return

  const rules = await prisma.automationRule.findMany({
    where: { workspaceId: input.workspaceId, enabled: true, triggerType: input.triggerType },
    include: { actions: { orderBy: { order: "asc" } } },
    orderBy: RULE_RUN_ORDER,
  })

  const ctx: DealEventContext = {
    workspaceId: input.workspaceId,
    dealId,
    event: input.event,
  }

  for (const rule of rules) {
    if (!(await matchesOtherSignalTrigger(input.triggerType, toSharedJsonValue(rule.triggerConfigJson), input.event, buildDealContext(deal)))) {
      continue
    }

    const typedRule = toAutomationRuleRecord(rule)
    const actions = rule.actions.map((action) => ({
      ...action,
      configJson: toSharedJsonValue(action.configJson),
    }))

    await executeRuleOrTrigger(typedRule, actions, {
      ctx,
      rule: typedRule,
      deal: buildDealContext(deal),
    })
  }
}

async function matchesOtherSignalTrigger(
  triggerType: OtherSignalTriggerType,
  triggerConfigJson: JsonValue,
  event: AppEvent,
  deal: DealContext
): Promise<boolean> {
  if (triggerType === "qr_code_used") {
    const parsed = qrCodeUsedTriggerSchema.safeParse(triggerConfigJson)
    if (!parsed.success) return false
    if (parsed.data.qrCodeId && parsed.data.qrCodeId !== readPayloadString(event, "qrCodeId")) return false
    if (parsed.data.purpose && parsed.data.purpose !== readPayloadString(event, "purpose")) return false
    return true
  }

  if (triggerType === "resource_reserved") {
    const parsed = resourceReservedTriggerSchema.safeParse(triggerConfigJson)
    if (!parsed.success) return false
    if (parsed.data.reservationId && parsed.data.reservationId !== readPayloadString(event, "reservationId")) return false
    if (parsed.data.resourceKey && parsed.data.resourceKey !== readPayloadString(event, "resourceKey")) return false
    return true
  }

  if (triggerType === "crm_form_submitted") {
    const parsed = crmFormSubmittedTriggerSchema.safeParse(triggerConfigJson)
    if (!parsed.success) return false
    if (parsed.data.formId && parsed.data.formId !== readPayloadString(event, "formId")) return false
    if (parsed.data.source && parsed.data.source !== readPayloadString(event, "source")) return false
    return true
  }

  if (triggerType === "customer_meeting_recorded") {
    const parsed = customerMeetingRecordedTriggerSchema.safeParse(triggerConfigJson)
    if (!parsed.success) return false
    if (parsed.data.meetingId && parsed.data.meetingId !== readPayloadString(event, "meetingId")) return false
    if (parsed.data.userId && parsed.data.userId !== readPayloadString(event, "userId")) return false
    return true
  }

  const parsed = returningCustomerTriggerSchema.safeParse(triggerConfigJson)
  if (!parsed.success) return false
  if (parsed.data.contactId && parsed.data.contactId !== deal.contactId) return false
  const contactId = parsed.data.contactId ?? deal.contactId
  if (!contactId) return false
  const previousDeals = await prisma.deal.count({
    where: {
      workspaceId: deal.workspaceId,
      contactId,
      deletedAt: null,
      id: { not: deal.id },
    },
  })
  return previousDeals >= parsed.data.minPreviousDeals
}

export async function processTimeBasedAutomation(job: TimeBasedAutomationJob) {
  if (job.kind === "chat_timeout") return processChatTimeout(job)

  const rule = await prisma.automationRule.findFirst({
    where: { id: job.ruleId, workspaceId: job.workspaceId, enabled: true },
    include: { actions: { orderBy: { order: "asc" } } },
  })
  if (!rule) return

  const parsedTrigger = timeBasedTriggerSchema.safeParse(rule.triggerConfigJson)
  if (!parsedTrigger.success) return
  // Bosqich yoki vaqt o'zgargan bo'lsa yangi taymer qo'yilgan; amallar esa hozirgi holatida bajariladi.
  if (parsedTrigger.data.stageId !== job.stageId || parsedTrigger.data.afterMinutes !== job.afterMinutes) return

  const deal = await prisma.deal.findFirst({ where: { id: job.dealId, workspaceId: job.workspaceId } })
  if (!deal || deal.deletedAt || deal.stageId !== job.stageId) return

  const currentStageChangedAt = toIsoString(deal.stageChangedAt)
  if (typeof job.stageChangedAt === "string" && currentStageChangedAt && currentStageChangedAt !== job.stageChangedAt) {
    // Bitim bosqichdan chiqib, qayta kirgan — bu job eski kirishga tegishli.
    logger.info({ ruleId: rule.id, dealId: deal.id }, "[automation] time-based job skipped: stage re-entered")
    return
  }
  // Muddatdan oldin ishga tushmasin (masalan, eski job + qayta kirish).
  if (deal.stageChangedAt && Date.now() - deal.stageChangedAt.getTime() < job.afterMinutes * 60_000 - 1_000) {
    logger.info({ ruleId: rule.id, dealId: deal.id }, "[automation] time-based job skipped: fired too early")
    return
  }

  // Yopilgan bitim (status won/lost) oddiy bosqichda qolib ketgan bo'lsa — ishlatmaymiz.
  if (deal.closedAt || CLOSED_DEAL_STATUSES.has(deal.status)) {
    const stage = await prisma.stage.findFirst({
      where: { id: deal.stageId, workspaceId: job.workspaceId },
      select: { stageType: true },
    })
    if (!stage || stage.stageType === "normal") return
  }

  // Bir xil (qoida, bitim, bosqichga kirish) uchun faqat bir marta bajariladi — dublikat joblardan himoya.
  const onceKey = `automation:time-based:${rule.id}:${deal.id}:${currentStageChangedAt ?? job.stageChangedAt ?? "legacy"}`
  if (!(await acquireOnceLock(onceKey, TIME_BASED_EXECUTION_LOCK_TTL_SECONDS))) {
    logger.info({ ruleId: rule.id, dealId: deal.id }, "[automation] duplicate time-based job skipped")
    return
  }

  const jobDepth = typeof job.automationDepth === "number" ? job.automationDepth : 0
  const event: AppEvent = {
    name: "automation.time_based",
    workspaceId: job.workspaceId,
    entityType: TIMELINE_ENTITY_DEAL,
    entityId: deal.id,
    payload: {
      ruleId: rule.id,
      stageId: deal.stageId,
      afterMinutes: job.afterMinutes,
      ...(jobDepth > 0 ? { automationDepth: jobDepth } : {}),
    },
  }

  const ctx: TimeBasedContext = { workspaceId: job.workspaceId, dealId: deal.id, stageId: job.stageId, event }
  const typedRule = toAutomationRuleRecord(rule)
  const actions = rule.actions.map((action) => ({
    ...action,
    configJson: toSharedJsonValue(action.configJson),
  }))

  await executeRuleOrTrigger(typedRule, actions, {
    ctx,
    rule: typedRule,
    deal: buildDealContext(deal),
  })
}
