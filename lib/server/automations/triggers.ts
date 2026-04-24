import { prisma } from "../db"
import type { AppEvent } from "../events"
import { createQueue } from "../queue"
import { QueueConfigValues } from "@/lib/constants"
import { runActionsSequentially } from "./actions"
import {
  stageEntryTriggerSchema,
  leadCreatedTriggerSchema,
  messageReceivedTriggerSchema,
  timeBasedTriggerSchema,
  triggerConfigSchemas,
} from "./schemas"
import type {
  StageEntryContext,
  LeadCreatedContext,
  MessageReceivedContext,
  TimeBasedContext,
  TimeBasedAutomationJob,
} from "./types"
import type { TriggerType } from "@/lib/types/automation"
import type { JsonValue } from "@/lib/shared/json"
import type { AutomationRuleRecord } from "./types"

const TIMELINE_ENTITY_DEAL = "deal"
const toSharedJsonValue = (value: unknown): JsonValue => value as JsonValue
const toAutomationRuleRecord = (rule: {
  id: string
  workspaceId: string
  pipelineId: string | null
  stageId: string | null
  triggerType: string
  triggerConfigJson: unknown
  enabled: boolean
}): AutomationRuleRecord => ({
  id: rule.id,
  workspaceId: rule.workspaceId,
  pipelineId: rule.pipelineId,
  stageId: rule.stageId,
  triggerType: rule.triggerType,
  triggerConfigJson: toSharedJsonValue(rule.triggerConfigJson),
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
    const typedRule = toAutomationRuleRecord(rule)
    const actions = rule.actions.map((action) => ({
      ...action,
      configJson: toSharedJsonValue(action.configJson),
    }))

    await runActionsSequentially(actions, {
      ctx,
      rule: typedRule,
      deal: { id: deal.id, workspaceId: deal.workspaceId, stageId: deal.stageId, pipelineId: deal.pipelineId, contactId: deal.contactId, ownerId: deal.ownerId, tags: deal.tags ?? [] },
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
    const typedRule = toAutomationRuleRecord(rule)
    const actions = rule.actions.map((action) => ({
      ...action,
      configJson: toSharedJsonValue(action.configJson),
    }))

    await runActionsSequentially(actions, {
      ctx,
      rule: typedRule,
      deal: { id: deal.id, workspaceId: deal.workspaceId, stageId: deal.stageId, pipelineId: deal.pipelineId, contactId: deal.contactId, ownerId: deal.ownerId, tags: deal.tags ?? [] },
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
    where: { workspaceId: ctx.workspaceId, enabled: true, triggerType: "message_received" },
    include: { actions: { orderBy: { order: "asc" } } },
  })

  for (const rule of rules) {
    const parsedTrigger = messageReceivedTriggerSchema.safeParse(rule.triggerConfigJson)
    if (!parsedTrigger.success) continue
    if (parsedTrigger.data.conversationId && parsedTrigger.data.conversationId !== ctx.conversationId) continue
    const typedRule = toAutomationRuleRecord(rule)
    const actions = rule.actions.map((action) => ({
      ...action,
      configJson: toSharedJsonValue(action.configJson),
    }))

    const deal = conversation.deal
    await runActionsSequentially(actions, {
      ctx,
      rule: typedRule,
      deal: { id: deal.id, workspaceId: deal.workspaceId, stageId: deal.stageId, pipelineId: deal.pipelineId, contactId: deal.contactId, ownerId: deal.ownerId, tags: deal.tags ?? [] },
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

  await runActionsSequentially(actions, {
    ctx,
    rule: typedRule,
    deal: { id: deal.id, workspaceId: deal.workspaceId, stageId: deal.stageId, pipelineId: deal.pipelineId, contactId: deal.contactId, ownerId: deal.ownerId, tags: deal.tags ?? [] },
  })
}
