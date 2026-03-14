import { prisma } from "../db"
import { emitEvent, recordTimelineEvent } from "../events"
import { enqueueWebhookDelivery } from "../webhooks"
import { hasResendConfig, sendEmail } from "../email"
import { enqueueOutboundMessage } from "../outbound"
import { broadcastToWorkspace } from "../realtime"
import { logger } from "../logger"
import type { AutomationContext } from "./types"
import {
  createTaskActionSchema,
  addTagActionSchema,
  removeTagActionSchema,
  assignUserActionSchema,
  changeFieldActionSchema,
  completeTaskActionSchema,
  sendEmailActionSchema,
  sendWebhookActionSchema,
  sendMessageActionSchema,
  sendAdEventActionSchema,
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

type AutomationActionRecord = {
  id: string
  workspaceId: string
  ruleId: string
  type: string
  configJson: JsonValue
}

export function validateActionConfig(actionType: ActionType, config: JsonValue) {
  return actionConfigSchemas[actionType].safeParse(config)
}

export async function runAction(action: AutomationActionRecord, context: AutomationContext) {
  const parsedAction = validateActionConfig(action.type as ActionType, action.configJson)
  if (!parsedAction.success) {
    logger.warn({ type: action.type, actionId: action.id }, "[automation] invalid action config")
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
      default:
        logger.warn({ type: action.type, actionId: action.id }, "[automation] unknown action type")
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : "Unknown error"
    logger.error({ actionType: action.type, actionId: action.id, error: errorMessage }, "[automation] action failed")

    broadcastToWorkspace(action.workspaceId, {
      type: "automation.error",
      payload: {
        actionType: action.type,
        error: errorMessage,
        dealId: context.deal.id,
        ruleId: action.ruleId
      }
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
        via: "automation"
      }
    })
  }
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
    payload: { via: "automation", dealId: deal.id, type: task.type, dueAt: task.dueAt, ownerId: task.ownerId },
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

async function handleChangeFieldAction(config: z.infer<typeof changeFieldActionSchema>, context: AutomationContext) {
  const { ctx, deal } = context

  if (config.field === "stageId") {
    const stage = await prisma.stage.findFirst({ where: { id: String(config.value), workspaceId: ctx.workspaceId } })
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
      payload: { fromStageId: previousStage, toStageId: stage.id, fromPipelineId: previousPipeline, toPipelineId: stage.pipelineId, via: "automation" },
    })

    await emitEvent({
      name: "deal.stage_changed",
      workspaceId: ctx.workspaceId,
      entityType: TIMELINE_ENTITY_TYPES.deal,
      entityId: deal.id,
      payload: { fromStageId: previousStage, toStageId: stage.id, fromPipelineId: previousPipeline, toPipelineId: stage.pipelineId, via: "automation" },
    })
    return
  }

  if (config.field === "ownerId") {
    const member = await prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: ctx.workspaceId, userId: String(config.value) } },
    })
    if (!member) return
    await prisma.deal.update({ where: { id: deal.id, workspaceId: ctx.workspaceId }, data: { ownerId: String(config.value) } })
    return
  }

  if (config.field === "valueCents") {
    const value = typeof config.value === "number" ? Math.trunc(config.value) : Number.parseInt(String(config.value), 10)
    await prisma.deal.update({ where: { id: deal.id, workspaceId: ctx.workspaceId }, data: { valueCents: Number.isNaN(value) ? 0 : value } })
    return
  }

  if (config.field === "leadSource") {
    await prisma.deal.update({ where: { id: deal.id, workspaceId: ctx.workspaceId }, data: { leadSource: String(config.value) } })
    return
  }

  if (config.field === "status") {
    await prisma.deal.update({ where: { id: deal.id, workspaceId: ctx.workspaceId }, data: { status: String(config.value) } })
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
  const fallbackContactEmail = deal.contactId
    ? (await prisma.contact.findFirst({ where: { id: deal.contactId, workspaceId: ctx.workspaceId }, select: { email: true } }))?.email
    : null

  const recipient = config.to ?? fallbackContactEmail

  if (!recipient) {
    await recordTimelineEvent({
      workspaceId: ctx.workspaceId, entityType: TIMELINE_ENTITY_TYPES.deal, entityId: deal.id,
      type: "automation.email_failed",
      payload: { subject: config.subject, preview: config.body.slice(0, 120), delivered: false, reason: "No recipient email provided", via: "automation" },
    })
    return
  }

  if (!hasResendConfig()) {
    await recordTimelineEvent({
      workspaceId: ctx.workspaceId, entityType: TIMELINE_ENTITY_TYPES.deal, entityId: deal.id,
      type: "automation.email_failed",
      payload: { to: recipient, subject: config.subject, preview: config.body.slice(0, 120), delivered: false, reason: "Resend not configured", via: "automation" },
    })
    return
  }

  const result = await sendEmail({ to: recipient, subject: config.subject || "", text: config.body, html: config.body })

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId, entityType: TIMELINE_ENTITY_TYPES.deal, entityId: deal.id,
    type: result.success ? "automation.email_sent" : "automation.email_failed",
    payload: { to: recipient, subject: config.subject, preview: config.body.slice(0, 120), delivered: result.success, reason: result.success ? undefined : result.error, via: "automation" },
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
      text: config.body,
      status: "pending",
    },
  })

  await enqueueOutboundMessage({ workspaceId: ctx.workspaceId, conversationId: conversation.id, messageId: message.id })

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId, entityType: TIMELINE_ENTITY_TYPES.conversation, entityId: conversation.id,
    type: "automation.message_enqueued",
    payload: { messageId: message.id, via: "automation" },
  })
}

async function handleSendAdEventAction(config: z.infer<typeof sendAdEventActionSchema>, { ctx, deal }: AutomationContext) {
  logger.info({ eventName: config.eventName, platform: config.platform, dealId: deal.id }, "[automation] Sending ad event")
  
  await recordTimelineEvent({
    workspaceId: ctx.workspaceId, entityType: TIMELINE_ENTITY_TYPES.deal, entityId: deal.id,
    type: "automation.ad_event_sent",
    payload: { eventName: config.eventName, platform: config.platform, via: "automation" },
  })
}
