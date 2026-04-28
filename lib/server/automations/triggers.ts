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
  callTriggerSchema,
  timeBasedTriggerSchema,
  triggerConfigSchemas,
} from "./schemas"
import type {
  StageEntryContext,
  LeadCreatedContext,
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
    const conversationId = typeof event.payload?.conversationId === "string" ? event.payload.conversationId : null
    if (!conversationId) return
    await runMessageReceivedAutomations({ workspaceId: event.workspaceId, conversationId, event })
  }

  if (event.name === "call.inbound" || event.name === "call.outbound" || event.name === "call.missed") {
    const conversationId = typeof event.payload?.conversationId === "string" ? event.payload.conversationId : null
    if (!conversationId) return
    await runCallAutomations({ workspaceId: event.workspaceId, conversationId, event })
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
      triggerType: { in: ["message_received", "first_message_received"] },
    },
    include: { actions: { orderBy: { order: "asc" } } },
  })

  for (const rule of rules) {
    const parsedTrigger = rule.triggerType === "first_message_received"
      ? firstMessageReceivedTriggerSchema.safeParse(rule.triggerConfigJson)
      : messageReceivedTriggerSchema.safeParse(rule.triggerConfigJson)
    if (!parsedTrigger.success) continue
    if (parsedTrigger.data.conversationId && parsedTrigger.data.conversationId !== ctx.conversationId) continue
    if (rule.triggerType === "first_message_received") {
      const messageCount = await prisma.message.count({
        where: { workspaceId: ctx.workspaceId, conversationId: ctx.conversationId, direction: "in" },
      })
      if (messageCount > 1) continue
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
