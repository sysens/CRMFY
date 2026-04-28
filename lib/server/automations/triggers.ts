import { prisma } from "../db"
import type { AppEvent } from "../events"
import { createQueue } from "../queue"
import { QueueConfigValues } from "@/lib/constants"
import { runActionsSequentially } from "./actions"
import { shouldRunAutomationForDeal } from "./conditions"
import {
  stageEntryTriggerSchema,
  leadCreatedTriggerSchema,
  messageReceivedTriggerSchema,
  firstMessageReceivedTriggerSchema,
  customerMessageKeywordTriggerSchema,
  callTriggerSchema,
  feedbackFormSubmittedTriggerSchema,
  chatAcceptedTriggerSchema,
  chatAcceptTimeoutTriggerSchema,
  emailActivityTriggerSchema,
  timeBasedTriggerSchema,
  triggerConfigSchemas,
} from "./schemas"
import type {
  StageEntryContext,
  LeadCreatedContext,
  DealEventContext,
  MessageReceivedContext,
  TimeBasedContext,
  TimeBasedAutomationJob,
  DealContext,
} from "./types"
import type { TriggerType } from "@/lib/types/automation"
import type { JsonValue } from "@/lib/shared/json"
import type { AutomationRuleRecord } from "./types"
import { emitEvent, recordTimelineEvent } from "../events"

const TIMELINE_ENTITY_DEAL = "deal"
const CONVERSATION_EMAIL_TRIGGERS = {
  "email.opened": "email_opened",
  "email.link_clicked": "email_link_clicked",
  "email.inbound": "incoming_email",
  "email.outbound_sent": "outgoing_email_sent",
} as const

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

const timeBasedQueue = createQueue(QueueConfigValues.TIME_BASED_AUTOMATION_QUEUE)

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

export async function handleAutomationsForEvent(event: AppEvent) {
  if (event.name === "deal.stage_changed") {
    const toStageId = extractStageIdFromPayload(event.payload)
    if (!toStageId || !event.entityId) return

    await scheduleTimeBasedRules({ workspaceId: event.workspaceId, dealId: event.entityId, stageId: toStageId })
    await runStageEntryAutomations({ workspaceId: event.workspaceId, dealId: event.entityId, stageId: toStageId, event })
  }

  if (event.name === "deal.created") {
    if (!event.entityId) return
    if (event.payload?.stageId && typeof event.payload.stageId === "string") {
      await scheduleTimeBasedRules({ workspaceId: event.workspaceId, dealId: event.entityId, stageId: String(event.payload.stageId) })
    }
    await runLeadCreatedAutomations({ workspaceId: event.workspaceId, dealId: event.entityId, event })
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

  if (event.name === "chat.accepted" || event.name === "chat.accept_timeout") {
    const conversationId = extractConversationIdFromEvent(event)
    if (!conversationId) return
    await runChatAutomations({
      workspaceId: event.workspaceId,
      conversationId,
      event,
      triggerType: event.name === "chat.accepted" ? "chat_accepted" : "chat_accept_timeout",
    })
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
}

function buildDealContext(deal: {
  id: string
  workspaceId: string
  stageId: string
  pipelineId: string
  contactId: string | null
  ownerId: string | null
  tags: string[] | null
}): DealContext {
  return {
    id: deal.id,
    workspaceId: deal.workspaceId,
    stageId: deal.stageId,
    pipelineId: deal.pipelineId,
    contactId: deal.contactId,
    ownerId: deal.ownerId,
    tags: deal.tags ?? [],
  }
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
  if (!shouldRunAutomationForDeal(rule.conditionJson, context.deal)) return

  if (rule.kind === "trigger") {
    if (!rule.stageId || context.deal.stageId === rule.stageId) return

    const stage = await prisma.stage.findFirst({
      where: {
        id: rule.stageId,
        workspaceId: rule.workspaceId,
        deletedAt: null,
      },
      select: { id: true, pipelineId: true },
    })
    if (!stage) return

    const previousStage = context.deal.stageId
    const previousPipeline = context.deal.pipelineId

    await prisma.deal.update({
      where: { id: context.deal.id, workspaceId: context.deal.workspaceId },
      data: { stageId: stage.id, pipelineId: stage.pipelineId },
    })

    await recordTimelineEvent({
      workspaceId: context.deal.workspaceId,
      entityType: TIMELINE_ENTITY_DEAL,
      entityId: context.deal.id,
      type: "automation.trigger_stage_moved",
      payload: {
        ruleId: rule.id,
        triggerType: rule.triggerType,
        fromStageId: previousStage,
        toStageId: stage.id,
        fromPipelineId: previousPipeline,
        toPipelineId: stage.pipelineId,
        via: "automation_trigger",
      },
    })

    await emitEvent({
      name: "deal.stage_changed",
      workspaceId: context.deal.workspaceId,
      entityType: TIMELINE_ENTITY_DEAL,
      entityId: context.deal.id,
      payload: {
        fromStageId: previousStage,
        toStageId: stage.id,
        fromPipelineId: previousPipeline,
        toPipelineId: stage.pipelineId,
        via: "automation_trigger",
      },
    })
    return
  }

  await runActionsSequentially(actions, context)
}

async function runStageEntryAutomations(ctx: StageEntryContext) {
  const deal = await prisma.deal.findFirst({ where: { id: ctx.dealId, workspaceId: ctx.workspaceId } })
  if (!deal) return

  const rules = await prisma.automationRule.findMany({
    where: { workspaceId: ctx.workspaceId, enabled: true, triggerType: "stage_entry" },
    include: { actions: { orderBy: { order: "asc" } } },
  })

  for (const rule of rules) {
    const parsedTrigger = stageEntryTriggerSchema.safeParse(rule.triggerConfigJson)
    if (!parsedTrigger.success || parsedTrigger.data.stageId !== ctx.stageId) continue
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
  })

  for (const rule of rules) {
    const parsedTrigger = leadCreatedTriggerSchema.safeParse(rule.triggerConfigJson)
    if (!parsedTrigger.success) continue
    if (parsedTrigger.data.pipelineId && parsedTrigger.data.pipelineId !== deal.pipelineId) continue
    if (parsedTrigger.data.stageId && parsedTrigger.data.stageId !== deal.stageId) continue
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

async function runMessageReceivedAutomations(ctx: MessageReceivedContext) {
  const conversation = await prisma.conversation.findFirst({
    where: { id: ctx.conversationId, workspaceId: ctx.workspaceId },
    include: { deal: true },
  })
  if (!conversation || !conversation.dealId || !conversation.deal) return

  const rules = await prisma.automationRule.findMany({
    where: {
      workspaceId: ctx.workspaceId,
      enabled: true,
      triggerType: { in: ["message_received", "first_message_received", "customer_message_keyword"] },
    },
    include: { actions: { orderBy: { order: "asc" } } },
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
    if (rule.triggerType === "first_message_received") {
      const messageCount = await prisma.message.count({
        where: { workspaceId: ctx.workspaceId, conversationId: ctx.conversationId, direction: "in" },
      })
      if (messageCount > 1) continue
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

    const deal = conversation.deal
    await executeRuleOrTrigger(typedRule, actions, {
      ctx,
      rule: typedRule,
      deal: buildDealContext(deal),
    })
  }
}

async function runChatAutomations(input: {
  workspaceId: string
  conversationId: string
  event: AppEvent
  triggerType: "chat_accepted" | "chat_accept_timeout"
}) {
  const conversation = await prisma.conversation.findFirst({
    where: { id: input.conversationId, workspaceId: input.workspaceId },
    include: { deal: true },
  })
  if (!conversation || !conversation.dealId || !conversation.deal) return

  const rules = await prisma.automationRule.findMany({
    where: { workspaceId: input.workspaceId, enabled: true, triggerType: input.triggerType },
    include: { actions: { orderBy: { order: "asc" } } },
  })

  for (const rule of rules) {
    const parsedTrigger =
      input.triggerType === "chat_accepted"
        ? chatAcceptedTriggerSchema.safeParse(rule.triggerConfigJson)
        : chatAcceptTimeoutTriggerSchema.safeParse(rule.triggerConfigJson)
    if (!parsedTrigger.success) continue
    if (parsedTrigger.data.conversationId && parsedTrigger.data.conversationId !== input.conversationId) continue
    if (parsedTrigger.data.assignedUserId && parsedTrigger.data.assignedUserId !== conversation.assignedUserId) continue

    const typedRule = toAutomationRuleRecord(rule)
    const actions = rule.actions.map((action) => ({
      ...action,
      configJson: toSharedJsonValue(action.configJson),
    }))

    await executeRuleOrTrigger(typedRule, actions, {
      ctx: { workspaceId: input.workspaceId, conversationId: input.conversationId, event: input.event },
      rule: typedRule,
      deal: buildDealContext(conversation.deal),
    })
  }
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
  if (!conversation || !conversation.dealId || !conversation.deal) return

  const rules = await prisma.automationRule.findMany({
    where: { workspaceId: input.workspaceId, enabled: true, triggerType: input.triggerType },
    include: { actions: { orderBy: { order: "asc" } } },
  })

  const deal = conversation.deal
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
  if (!conversation || !conversation.dealId || !conversation.deal) return

  const triggerType =
    ctx.event.name === "call.inbound"
      ? "call_inbound"
      : ctx.event.name === "call.outbound"
        ? "call_outbound"
        : "call_missed"

  const rules = await prisma.automationRule.findMany({
    where: { workspaceId: ctx.workspaceId, enabled: true, triggerType },
    include: { actions: { orderBy: { order: "asc" } } },
  })

  const deal = conversation.deal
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

async function scheduleTimeBasedRules(input: { workspaceId: string; dealId: string; stageId: string }) {
  const rules = await prisma.automationRule.findMany({
    where: { workspaceId: input.workspaceId, enabled: true, triggerType: "time_based" },
    select: { id: true, triggerConfigJson: true },
  })

  for (const rule of rules) {
    const parsed = timeBasedTriggerSchema.safeParse(rule.triggerConfigJson)
    if (!parsed.success || parsed.data.stageId !== input.stageId) continue

    const delayMs = parsed.data.afterMinutes * 60_000
    const job: TimeBasedAutomationJob = {
      workspaceId: input.workspaceId,
      dealId: input.dealId,
      ruleId: rule.id,
      stageId: input.stageId,
      afterMinutes: parsed.data.afterMinutes,
    }

    await timeBasedQueue.add(`time:${rule.id}:${input.dealId}`, job, {
      delay: delayMs,
      maxAttempts: 3,
    })
  }
}

export async function processTimeBasedAutomation(job: TimeBasedAutomationJob) {
  const rule = await prisma.automationRule.findFirst({
    where: { id: job.ruleId, workspaceId: job.workspaceId, enabled: true },
    include: { actions: { orderBy: { order: "asc" } } },
  })
  if (!rule) return

  const parsedTrigger = timeBasedTriggerSchema.safeParse(rule.triggerConfigJson)
  if (!parsedTrigger.success) return
  if (parsedTrigger.data.stageId !== job.stageId || parsedTrigger.data.afterMinutes !== job.afterMinutes) return

  const deal = await prisma.deal.findFirst({ where: { id: job.dealId, workspaceId: job.workspaceId } })
  if (!deal || deal.stageId !== job.stageId) return

  const event: AppEvent = {
    name: "automation.time_based",
    workspaceId: job.workspaceId,
    entityType: TIMELINE_ENTITY_DEAL,
    entityId: deal.id,
    payload: { ruleId: rule.id, stageId: deal.stageId, afterMinutes: job.afterMinutes },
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
