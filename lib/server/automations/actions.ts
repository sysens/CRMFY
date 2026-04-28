import { prisma } from "../db"
import { emitEvent, recordTimelineEvent, type AppEvent } from "../events"
import { enqueueWebhookDelivery } from "../webhooks"
import { hasResendConfig, sendEmail } from "../email"
import { enqueueOutboundMessage } from "../outbound"
import { broadcastToWorkspace } from "../realtime"
import { logger } from "../logger"
import { createQueue } from "../queue"
import { redis } from "../redis"
import { recordAuditLog } from "../audit-logger"
import type {
  AutomationContext,
  AutomationRuleRecord,
  DealContext,
  DelayedAutomationJob,
} from "./types"
import { DELAYED_AUTOMATION_QUEUE } from "./types"
import { renderAutomationTemplate } from "./templates"
import {
  createTaskActionSchema,
  addTagActionSchema,
  removeTagActionSchema,
  assignUserActionSchema,
  assignRoundRobinOnlineActionSchema,
  changeFieldActionSchema,
  completeTaskActionSchema,
  sendEmailActionSchema,
  sendWebhookActionSchema,
  sendMessageActionSchema,
  sendAdEventActionSchema,
  sendSmsActionSchema,
  sendNotificationActionSchema,
  addTimelineCommentActionSchema,
  waitDelayActionSchema,
  actionConfigSchemas,
} from "./schemas"
import type { ActionType } from "@/lib/types/automation"
import type { JsonValue } from "@/lib/shared/json"
import type { z } from "zod"

const DIRECTION_OUT = "out"
const TASK_TYPE_CALL = "call"
const TIMELINE_ENTITY_TYPES = {
  deal: "deal",
  task: "task",
  conversation: "conversation",
} as const

const delayedAutomationQueue = createQueue<DelayedAutomationJob>(DELAYED_AUTOMATION_QUEUE)

type AutomationActionRecord = {
  id: string
  workspaceId: string
  ruleId: string
  type: string
  configJson: JsonValue
  order?: number
}

type PersistedRuleRecord = {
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
}

const toSharedJsonValue = (value: unknown): JsonValue => value as JsonValue

function toAutomationRuleRecord(rule: PersistedRuleRecord): AutomationRuleRecord {
  return {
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
  }
}

function buildDealContext(deal: {
  id: string
  workspaceId: string
  stageId: string
  pipelineId: string
  contactId: string | null
  ownerId: string | null
  tags: string[]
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

async function recordActionAudit(
  action: AutomationActionRecord,
  context: AutomationContext,
  status: "success" | "failed" | "scheduled" | "invalid" | "skipped",
  error?: string,
  extra?: Record<string, unknown>
) {
  await recordAuditLog({
    workspaceId: action.workspaceId,
    userId: context.deal.ownerId ?? undefined,
    action: "automation.action.execute",
    entityType: "automation_rule",
    entityId: action.ruleId,
    payload: {
      actionId: action.id,
      actionType: action.type,
      triggerType: context.rule.triggerType,
      dealId: context.deal.id,
      status,
      error,
      ...extra,
    },
  })
}

export function validateActionConfig(actionType: ActionType, config: JsonValue) {
  return actionConfigSchemas[actionType].safeParse(config)
}

export async function runAction(action: AutomationActionRecord, context: AutomationContext) {
  const parsedAction = validateActionConfig(action.type as ActionType, action.configJson)
  if (!parsedAction.success) {
    logger.warn({ type: action.type, actionId: action.id }, "[automation] invalid action config")
    await recordActionAudit(action, context, "invalid")
    return
  }

  try {
    switch (action.type) {
      case "create_task":
        await handleCreateTaskAction(parsedAction.data, context)
        break
      case "add_tag":
        await handleAddTagAction(parsedAction.data, context)
        break
      case "remove_tag":
        await handleRemoveTagAction(parsedAction.data, context)
        break
      case "assign_user":
        await handleAssignUserAction(parsedAction.data, context)
        break
      case "assign_round_robin_online":
        await handleAssignRoundRobinOnlineAction(parsedAction.data, context)
        break
      case "change_field":
        await handleChangeFieldAction(parsedAction.data, context)
        break
      case "complete_task":
        await handleCompleteTaskAction(parsedAction.data, context)
        break
      case "send_email":
        await handleSendEmailAction(parsedAction.data, context)
        break
      case "send_webhook":
        await handleSendWebhookAction(parsedAction.data, context)
        break
      case "send_message":
        await handleSendMessageAction(parsedAction.data, context)
        break
      case "send_ad_event":
        await handleSendAdEventAction(parsedAction.data, context)
        break
      case "send_sms":
        await handleSendSmsAction(parsedAction.data, context)
        break
      case "send_notification":
        await handleSendNotificationAction(parsedAction.data, context)
        break
      case "add_timeline_comment":
        await handleAddTimelineCommentAction(parsedAction.data, context)
        break
      case "wait_delay":
        await handleWaitDelayAction(parsedAction.data, context)
        break
      default:
        logger.warn({ type: action.type, actionId: action.id }, "[automation] unknown action type")
        await recordActionAudit(action, context, "skipped")
        return
    }

    await recordActionAudit(action, context, "success")
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : "Unknown error"
    logger.error({ actionType: action.type, actionId: action.id, error: errorMessage }, "[automation] action failed")

    broadcastToWorkspace(action.workspaceId, {
      type: "automation.error",
      payload: {
        actionType: action.type,
        error: errorMessage,
        dealId: context.deal.id,
        ruleId: action.ruleId,
      },
    })

    await recordTimelineEvent({
      workspaceId: action.workspaceId,
      entityType: TIMELINE_ENTITY_TYPES.deal,
      entityId: context.deal.id,
      type: "automation.failed",
      payload: {
        actionType: action.type,
        actionId: action.id,
        ruleId: action.ruleId,
        error: errorMessage,
        via: "automation",
      },
    })

    await recordActionAudit(action, context, "failed", errorMessage)
  }
}

export async function runActionsSequentially(
  actions: AutomationActionRecord[],
  context: AutomationContext,
  startIndex: number = 0
) {
  for (let index = startIndex; index < actions.length; index += 1) {
    const action = actions[index]
    const parsedAction = validateActionConfig(action.type as ActionType, action.configJson)
    if (!parsedAction.success) {
      logger.warn({ type: action.type, actionId: action.id }, "[automation] invalid action config")
      await recordActionAudit(action, context, "invalid")
      continue
    }

    if (action.type === "wait_delay") {
      await scheduleDelayedContinuation(
        action,
        parsedAction.data as z.infer<typeof waitDelayActionSchema>,
        context,
        index + 1
      )
      return
    }

    await runAction(action, context)
  }
}

async function scheduleDelayedContinuation(
  action: AutomationActionRecord,
  config: z.infer<typeof waitDelayActionSchema>,
  context: AutomationContext,
  resumeFromIndex: number
) {
  if (resumeFromIndex < 0) return

  const idempotencyKey = [
    context.rule.id,
    context.deal.id,
    action.id,
    context.deal.stageId,
    resumeFromIndex,
  ].join(":")
  const lockKey = `automation:wait-delay:${idempotencyKey}`
  const ttlSeconds = Math.max(3_600, config.delayMinutes * 60 + 86_400)
  const lockAcquired = await redis.set(lockKey, "scheduled", { ex: ttlSeconds, nx: true })
  if (!lockAcquired) {
    await recordActionAudit(action, context, "skipped", undefined, { reason: "duplicate_delay" })
    return
  }

  const job: DelayedAutomationJob = {
    workspaceId: context.rule.workspaceId,
    dealId: context.deal.id,
    ruleId: context.rule.id,
    expectedStageId: context.deal.stageId,
    resumeFromIndex,
    scheduledByActionId: action.id,
    delayMinutes: config.delayMinutes,
    idempotencyKey,
  }

  await delayedAutomationQueue.add(idempotencyKey, job, {
    delay: config.delayMinutes * 60_000,
    maxAttempts: 3,
  })

  await recordTimelineEvent({
    workspaceId: context.rule.workspaceId,
    entityType: TIMELINE_ENTITY_TYPES.deal,
    entityId: context.deal.id,
    type: "automation.wait_delay_scheduled",
    payload: {
      actionId: action.id,
      ruleId: context.rule.id,
      delayMinutes: config.delayMinutes,
      resumeFromIndex,
      via: "automation",
    },
  })

  await recordActionAudit(action, context, "scheduled", undefined, {
    delayMinutes: config.delayMinutes,
    resumeFromIndex,
  })
}

export async function processDelayedAutomationJob(job: DelayedAutomationJob) {
  const rule = await prisma.automationRule.findFirst({
    where: {
      id: job.ruleId,
      workspaceId: job.workspaceId,
      enabled: true,
    },
    include: {
      actions: { orderBy: { order: "asc" } },
    },
  })
  if (!rule) return

  const deal = await prisma.deal.findFirst({
    where: {
      id: job.dealId,
      workspaceId: job.workspaceId,
    },
  })
  if (!deal) return
  if (deal.stageId !== job.expectedStageId) {
    logger.info(
      { dealId: deal.id, expectedStageId: job.expectedStageId, currentStageId: deal.stageId },
      "[automation] delayed continuation skipped because stage changed"
    )
    return
  }

  const event: AppEvent = {
    name: "automation.wait_delay_resumed",
    workspaceId: job.workspaceId,
    entityType: TIMELINE_ENTITY_TYPES.deal,
    entityId: deal.id,
    payload: {
      ruleId: rule.id,
      resumeFromIndex: job.resumeFromIndex,
      scheduledByActionId: job.scheduledByActionId,
    },
  }

  await runActionsSequentially(
    rule.actions.map((action) => ({
      ...action,
      configJson: toSharedJsonValue(action.configJson),
    })),
    {
      ctx: {
        workspaceId: job.workspaceId,
        dealId: deal.id,
        stageId: deal.stageId,
        event,
      },
      rule: toAutomationRuleRecord(rule),
      deal: buildDealContext({
        id: deal.id,
        workspaceId: deal.workspaceId,
        stageId: deal.stageId,
        pipelineId: deal.pipelineId,
        contactId: deal.contactId,
        ownerId: deal.ownerId,
        tags: deal.tags ?? [],
      }),
    },
    job.resumeFromIndex
  )
}

async function handleCreateTaskAction(
  config: z.infer<typeof createTaskActionSchema>,
  { ctx, deal }: AutomationContext
) {
  const ownerId = config.ownerId ?? deal.ownerId
  if (!ownerId) return

  const dueInMinutes =
    typeof config.dueInMinutes === "number" && Number.isFinite(config.dueInMinutes)
      ? config.dueInMinutes
      : 0
  const dueAt = new Date(Date.now() + dueInMinutes * 60_000)

  const task = await prisma.task.create({
    data: {
      workspaceId: deal.workspaceId,
      type: config.type ?? TASK_TYPE_CALL,
      dueAt,
      contactId: deal.contactId ?? undefined,
      dealId: deal.id,
      ownerId,
    },
  })

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_TYPES.task,
    entityId: task.id,
    type: "task.created",
    payload: {
      via: "automation",
      dealId: deal.id,
      type: task.type,
      dueAt: task.dueAt,
      ownerId: task.ownerId,
    },
  })
}

async function handleAddTagAction(config: z.infer<typeof addTagActionSchema>, { deal }: AutomationContext) {
  const existing = Array.isArray(deal.tags) ? deal.tags : []
  if (existing.includes(config.tag)) return

  await prisma.deal.update({
    where: { id: deal.id, workspaceId: deal.workspaceId },
    data: { tags: [...existing, config.tag] },
  })
}

async function handleRemoveTagAction(config: z.infer<typeof removeTagActionSchema>, { deal }: AutomationContext) {
  const existing = Array.isArray(deal.tags) ? deal.tags : []
  if (!existing.includes(config.tag)) return

  await prisma.deal.update({
    where: { id: deal.id, workspaceId: deal.workspaceId },
    data: { tags: existing.filter((tag) => tag !== config.tag) },
  })
}

async function handleAssignUserAction(config: z.infer<typeof assignUserActionSchema>, { ctx, deal }: AutomationContext) {
  const member = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId: ctx.workspaceId, userId: config.userId } },
  })
  if (!member) return

  await prisma.deal.update({
    where: { id: deal.id, workspaceId: ctx.workspaceId },
    data: { ownerId: config.userId },
  })
}

async function resolveRoundRobinOrgUnitId(
  workspaceId: string,
  configuredOrgUnitId: string | undefined,
  pipelineId: string
): Promise<string | null> {
  if (configuredOrgUnitId) {
    return configuredOrgUnitId
  }

  const pipeline = await prisma.pipeline.findFirst({
    where: { id: pipelineId, workspaceId, deletedAt: null },
    select: { orgUnitId: true },
  })

  return pipeline?.orgUnitId ?? null
}

async function handleAssignRoundRobinOnlineAction(
  config: z.infer<typeof assignRoundRobinOnlineActionSchema>,
  { ctx, deal }: AutomationContext
) {
  const targetOrgUnitId = await resolveRoundRobinOrgUnitId(
    ctx.workspaceId,
    config.orgUnitId,
    deal.pipelineId
  )

  const members = await prisma.workspaceMember.findMany({
    where: {
      workspaceId: ctx.workspaceId,
      ...(targetOrgUnitId ? { orgUnitId: targetOrgUnitId } : {}),
      customRole: {
        is: {
          name: {
            equals: config.roleName,
            mode: "insensitive",
          },
        },
      },
    },
    select: {
      id: true,
      userId: true,
      lastAssignedAt: true,
      createdAt: true,
    },
    orderBy: [{ lastAssignedAt: "asc" }, { createdAt: "asc" }],
  })

  if (members.length === 0) {
    await recordTimelineEvent({
      workspaceId: ctx.workspaceId,
      entityType: TIMELINE_ENTITY_TYPES.deal,
      entityId: deal.id,
      type: "automation.round_robin_skipped",
      payload: {
        roleName: config.roleName,
        orgUnitId: targetOrgUnitId,
        reason: "no_members",
        via: "automation",
      },
    })
    return
  }

  const eligibleMembers = config.requireOnline
    ? await filterOnlineMembers(ctx.workspaceId, members)
    : members
  const selectedMember = eligibleMembers[0] ?? null

  if (!selectedMember) {
    await recordTimelineEvent({
      workspaceId: ctx.workspaceId,
      entityType: TIMELINE_ENTITY_TYPES.deal,
      entityId: deal.id,
      type: "automation.round_robin_skipped",
      payload: {
        roleName: config.roleName,
        orgUnitId: targetOrgUnitId,
        reason: "no_online_members",
        via: "automation",
      },
    })
    return
  }

  const assignedAt = new Date()
  await prisma.$transaction([
    prisma.deal.update({
      where: { id: deal.id, workspaceId: ctx.workspaceId },
      data: {
        ownerId: selectedMember.userId,
        ...(targetOrgUnitId ? { orgUnitId: targetOrgUnitId } : {}),
      },
    }),
    prisma.workspaceMember.update({
      where: { id: selectedMember.id },
      data: { lastAssignedAt: assignedAt },
    }),
  ])

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_TYPES.deal,
    entityId: deal.id,
    type: "automation.round_robin_assigned",
    payload: {
      userId: selectedMember.userId,
      roleName: config.roleName,
      orgUnitId: targetOrgUnitId,
      requireOnline: config.requireOnline,
      via: "automation",
    },
  })
}

async function filterOnlineMembers<T extends { userId: string }>(
  workspaceId: string,
  members: T[]
): Promise<T[]> {
  const presences = await prisma.employeePresence.findMany({
    where: {
      workspaceId,
      status: "ONLINE",
      userId: { in: members.map((member) => member.userId) },
    },
    select: { userId: true },
  })
  const onlineUserIds = new Set(presences.map((presence) => presence.userId))
  return members.filter((member) => onlineUserIds.has(member.userId))
}

async function handleChangeFieldAction(config: z.infer<typeof changeFieldActionSchema>, context: AutomationContext) {
  const { ctx, deal } = context

  if (config.field === "stageId") {
    const stage = await prisma.stage.findFirst({
      where: { id: String(config.value), workspaceId: ctx.workspaceId },
    })
    if (!stage) return

    const previousStage = deal.stageId
    const previousPipeline = deal.pipelineId

    await prisma.deal.update({
      where: { id: deal.id, workspaceId: ctx.workspaceId },
      data: { stageId: stage.id, pipelineId: stage.pipelineId },
    })

    await recordTimelineEvent({
      workspaceId: ctx.workspaceId,
      entityType: TIMELINE_ENTITY_TYPES.deal,
      entityId: deal.id,
      type: "deal.stage_changed",
      payload: {
        fromStageId: previousStage,
        toStageId: stage.id,
        fromPipelineId: previousPipeline,
        toPipelineId: stage.pipelineId,
        via: "automation",
      },
    })

    await emitEvent({
      name: "deal.stage_changed",
      workspaceId: ctx.workspaceId,
      entityType: TIMELINE_ENTITY_TYPES.deal,
      entityId: deal.id,
      payload: {
        fromStageId: previousStage,
        toStageId: stage.id,
        fromPipelineId: previousPipeline,
        toPipelineId: stage.pipelineId,
        via: "automation",
      },
    })
    return
  }

  if (config.field === "ownerId") {
    const member = await prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: ctx.workspaceId, userId: String(config.value) } },
    })
    if (!member) return
    await prisma.deal.update({
      where: { id: deal.id, workspaceId: ctx.workspaceId },
      data: { ownerId: String(config.value) },
    })
    return
  }

  if (config.field === "valueCents") {
    const value =
      typeof config.value === "number"
        ? Math.trunc(config.value)
        : Number.parseInt(String(config.value), 10)
    await prisma.deal.update({
      where: { id: deal.id, workspaceId: ctx.workspaceId },
      data: { valueCents: Number.isNaN(value) ? 0 : value },
    })
    return
  }

  if (config.field === "leadSource") {
    await prisma.deal.update({
      where: { id: deal.id, workspaceId: ctx.workspaceId },
      data: { leadSource: String(config.value) },
    })
    return
  }

  if (config.field === "status") {
    await prisma.deal.update({
      where: { id: deal.id, workspaceId: ctx.workspaceId },
      data: { status: String(config.value) },
    })
  }
}

async function handleCompleteTaskAction(config: z.infer<typeof completeTaskActionSchema>, { ctx }: AutomationContext) {
  const task = await prisma.task.findFirst({ where: { id: config.taskId, workspaceId: ctx.workspaceId } })
  if (!task || task.isDone) return

  const updated = await prisma.task.update({
    where: { id: task.id },
    data: { isDone: true, doneAt: new Date() },
  })

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_TYPES.task,
    entityId: updated.id,
    type: "task.completed",
    payload: { via: "automation" },
  })
}

async function handleSendEmailAction(config: z.infer<typeof sendEmailActionSchema>, { ctx, deal }: AutomationContext) {
  const body = renderAutomationTemplate(config.body, deal)
  const fallbackContactEmail = deal.contactId
    ? (
        await prisma.contact.findFirst({
          where: { id: deal.contactId, workspaceId: ctx.workspaceId },
          select: { email: true },
        })
      )?.email
    : null

  const recipient = config.to ?? fallbackContactEmail

  if (!recipient) {
    await recordTimelineEvent({
      workspaceId: ctx.workspaceId,
      entityType: TIMELINE_ENTITY_TYPES.deal,
      entityId: deal.id,
      type: "automation.email_failed",
      payload: {
        subject: config.subject,
        preview: body.slice(0, 120),
        delivered: false,
        reason: "No recipient email provided",
        via: "automation",
      },
    })
    return
  }

  if (!hasResendConfig()) {
    await recordTimelineEvent({
      workspaceId: ctx.workspaceId,
      entityType: TIMELINE_ENTITY_TYPES.deal,
      entityId: deal.id,
      type: "automation.email_failed",
      payload: {
        to: recipient,
        subject: config.subject,
        preview: body.slice(0, 120),
        delivered: false,
        reason: "Resend not configured",
        via: "automation",
      },
    })
    return
  }

  const result = await sendEmail({
    to: recipient,
    subject: config.subject || "",
    text: body,
    html: body,
  })

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_TYPES.deal,
    entityId: deal.id,
    type: result.success ? "automation.email_sent" : "automation.email_failed",
    payload: {
      to: recipient,
      subject: config.subject,
      preview: body.slice(0, 120),
      delivered: result.success,
      reason: result.success ? undefined : result.error,
      via: "automation",
    },
  })
}

async function handleSendWebhookAction(config: z.infer<typeof sendWebhookActionSchema>, { ctx, deal, rule }: AutomationContext) {
  const delivery = {
    subscriptionId: `automation:${rule.id}`,
    url: config.url,
    secret: config.secret,
    event: {
      name: ctx.event.name,
      workspaceId: ctx.workspaceId,
      entityId: deal.id,
      payload: ctx.event.payload ?? {},
      timestamp: new Date().toISOString(),
    },
    attempt: 1,
    maxAttempts: 5,
  }

  await enqueueWebhookDelivery(delivery)
}

async function handleSendMessageAction(config: z.infer<typeof sendMessageActionSchema>, { ctx, deal }: AutomationContext) {
  const conversation = await prisma.conversation.findFirst({
    where: { dealId: deal.id, workspaceId: ctx.workspaceId },
    orderBy: { lastMessageAt: "desc" },
  })

  if (!conversation) {
    logger.warn({ dealId: deal.id }, "[automation] no conversation found for deal")
    return
  }

  const message = await prisma.message.create({
    data: {
      workspaceId: ctx.workspaceId,
      conversationId: conversation.id,
      direction: DIRECTION_OUT,
      text: renderAutomationTemplate(config.body, deal),
      status: "pending",
    },
  })

  await enqueueOutboundMessage({
    workspaceId: ctx.workspaceId,
    conversationId: conversation.id,
    messageId: message.id,
  })

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_TYPES.conversation,
    entityId: conversation.id,
    type: "automation.message_enqueued",
    payload: { messageId: message.id, via: "automation" },
  })
}

async function handleSendAdEventAction(config: z.infer<typeof sendAdEventActionSchema>, { ctx, deal }: AutomationContext) {
  logger.info(
    { eventName: config.eventName, platform: config.platform, dealId: deal.id },
    "[automation] Sending ad event"
  )

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_TYPES.deal,
    entityId: deal.id,
    type: "automation.ad_event_sent",
    payload: { eventName: config.eventName, platform: config.platform, via: "automation" },
  })
}

async function handleSendSmsAction(config: z.infer<typeof sendSmsActionSchema>, { ctx, deal }: AutomationContext) {
  logger.info({ phone: config.phone, dealId: deal.id }, "[automation] Sending SMS")

  try {
    const response = await fetch(
      `${process.env.HTTPSMS_API_URL || "https://api.httpsms.com"}/v1/messages/send`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": process.env.HTTPSMS_API_KEY || "",
        },
        body: JSON.stringify({
          from: process.env.HTTPSMS_FROM_NUMBER || "",
          to: config.phone,
          content: renderAutomationTemplate(config.body, deal),
        }),
      }
    )

    if (!response.ok) {
      logger.warn({ status: response.status, dealId: deal.id }, "[automation] SMS send failed")
    }
  } catch (error) {
    logger.error({ error, dealId: deal.id }, "[automation] SMS send error")
  }

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_TYPES.deal,
    entityId: deal.id,
    type: "automation.sms_sent",
    payload: { phone: config.phone, via: "automation" },
  })
}

async function handleSendNotificationAction(
  config: z.infer<typeof sendNotificationActionSchema>,
  { ctx, deal }: AutomationContext
) {
  const recipientId = config.recipientId || deal.ownerId
  if (!recipientId) {
    logger.warn({ dealId: deal.id }, "[automation] no recipient for notification")
    return
  }

  logger.info({ recipientId, dealId: deal.id }, "[automation] Sending notification")

  await prisma.notification.create({
    data: {
      workspaceId: ctx.workspaceId,
      userId: recipientId,
      title: config.title,
      body: renderAutomationTemplate(config.message, deal),
      type: "AUTOMATION",
      link: `/deals?id=${deal.id}`,
      dedupeKey: `${deal.id}:${config.title}:${recipientId}`,
    },
  })

  broadcastToWorkspace(ctx.workspaceId, {
    type: "notification",
    payload: {
      title: config.title,
      message: renderAutomationTemplate(config.message, deal),
      type: "info",
      link: `/deals?id=${deal.id}`,
    },
  })
}

async function handleAddTimelineCommentAction(
  config: z.infer<typeof addTimelineCommentActionSchema>,
  { ctx, deal }: AutomationContext
) {
  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_TYPES.deal,
    entityId: deal.id,
    type: "automation.comment_added",
    payload: {
      comment: renderAutomationTemplate(config.comment, deal),
      via: "automation",
    },
  })
}

async function handleWaitDelayAction(config: z.infer<typeof waitDelayActionSchema>, { ctx, deal }: AutomationContext) {
  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_TYPES.deal,
    entityId: deal.id,
    type: "automation.wait_delay",
    payload: { delayMinutes: config.delayMinutes, via: "automation" },
  })
}
