import { bumpDashboardCacheVersion } from "../cache"
import { prisma } from "../db"
import { buildTrackedEmailHtml } from "../email-tracking"
import { emitEvent, recordTimelineEvent, type AppEvent } from "../events"
import { enqueueWebhookDelivery } from "../webhooks"
import { sendWorkspaceEmail } from "../workspace-email"
import { enqueueOutboundMessage } from "../outbound"
import { broadcastToWorkspace } from "../realtime"
import { logger } from "../logger"
import { createNotifications } from "../notifications"
import { createQueue } from "../queue"
import { redis } from "../redis"
import { emitStatusChanged } from "../status-events"
import { recordAuditLog } from "../audit-logger"
import { originateSipCall } from "../telephony/sip.service"
import { invalidateDealCaches } from "@/lib/server/services/deal/deal.service"
import { changeDealStatus, moveDealToStage } from "@/lib/server/services/deal/deal-transition"
import { presenceOnlineSince } from "@/lib/server/services/presence/presence.types"
import { markRemindersRead } from "@/lib/server/services/task/task.repository"
import { taskService } from "@/lib/server/services/task/task.service"
import { getApplicationStatusDates } from "@/lib/shared/application-workflow"
import type { ApplicationStatus, Provider } from "@/lib/shared/prisma-enums"
import type {
  AutomationContext,
  AutomationRuleRecord,
  DealContext,
  DelayedAutomationJob,
} from "./types"
import { DELAYED_AUTOMATION_QUEUE } from "./types"
import { ReportedActionError, toTimelineReason } from "./action-errors"
import { renderAutomationTemplate, textToEmailHtml } from "./templates"
import { withDealTemplateVars, withStoredTemplateVars, loadDealTemplateVars } from "./template-vars"
import { getActiveAutomationChain, runInAutomationChain } from "./chain"
import { buildDealContext, reloadDealContext } from "./deal-context"
import {
  createTaskActionSchema,
  addTagActionSchema,
  removeTagActionSchema,
  assignUserActionSchema,
  assignRoundRobinOnlineActionSchema,
  changeFieldActionSchema,
  completeTaskActionSchema,
  completeDealTasksActionSchema,
  scheduleActivityActionSchema,
  sendEmailActionSchema,
  sendWebhookActionSchema,
  sendMessageActionSchema,
  sendWhatsappMessageActionSchema,
  makeCallActionSchema,
  sendAdEventActionSchema,
  sendSmsActionSchema,
  sendNotificationActionSchema,
  addTimelineCommentActionSchema,
  createFeedPostActionSchema,
  createInternalChatActionSchema,
  addInternalChatMembersActionSchema,
  sendInternalChatMessageActionSchema,
  sendDirectEmployeeMessageActionSchema,
  sendEmployeeEmailActionSchema,
  sendEmployeeSmsActionSchema,
  sendDocumentForSignatureActionSchema,
  createDocumentActionSchema,
  updateEntityDetailsActionSchema,
  getEntityDetailsValuesActionSchema,
  createPaymentLinkActionSchema,
  processAutoPaymentActionSchema,
  getPaymentInformationActionSchema,
  createPaymentResourceActionSchema,
  getProductItemInformationActionSchema,
  createRepeatLeadActionSchema,
  copyDealActionSchema,
  updateCrmItemActionSchema,
  changeObserversActionSchema,
  changeResponsiblePersonActionSchema,
  changeStageActionSchema,
  changePipelineActionSchema,
  deleteCrmItemActionSchema,
  updateContactActionSchema,
  updateCompanyActionSchema,
  addCustomerToExceptionsActionSchema,
  addProductItemActionSchema,
  copyOrMoveProductItemsActionSchema,
  deleteProductItemsActionSchema,
  getTaskInformationActionSchema,
  createListItemActionSchema,
  updateListItemActionSchema,
  getListItemInformationActionSchema,
  calculateMathOperationActionSchema,
  updateVariableActionSchema,
  createSpaItemActionSchema,
  updateSpaItemActionSchema,
  getSpaItemInformationActionSchema,
  deleteSpaItemActionSchema,
  createQrCodeActionSchema,
  createCrmItemActionSchema,
  getCrmItemInformationActionSchema,
  deleteGenericCrmItemActionSchema,
  getEmployeeInformationActionSchema,
  reserveResourceActionSchema,
  cancelReservationActionSchema,
  generateCodeActionSchema,
  waitDelayActionSchema,
  validateApplicationDocumentsActionSchema,
  sendTelegramToEmployeeActionSchema,
  actionConfigSchemas,
} from "./schemas"
import {
  handleCreateDocumentAction,
  handleGetEntityDetailsValuesAction,
  handleSendDocumentForSignatureAction,
  handleUpdateEntityDetailsAction,
} from "./document-actions"
import {
  handleCreatePaymentLinkAction,
  handleCreatePaymentResourceAction,
  handleGetPaymentInformationAction,
  handleProcessAutoPaymentAction,
} from "./payment-actions"
import { handleGetProductItemInformationAction } from "./delivery-actions"
import {
  handleCopyDealAction,
  handleCreateRepeatLeadAction,
} from "./recurring-sales-actions"
import {
  handleChangeObserversAction,
  handleChangeResponsiblePersonAction,
  handleUpdateCrmItemAction,
} from "./workflow-item-actions"
import {
  handleChangePipelineAction,
  handleChangeStageAction,
  handleDeleteCrmItemAction,
} from "./workflow-stage-actions"
import {
  handleAddCustomerToExceptionsAction,
  handleUpdateCompanyAction,
  handleUpdateContactAction,
} from "./customer-info-actions"
import {
  handleAddProductItemAction,
  handleCopyOrMoveProductItemsAction,
  handleDeleteProductItemsAction,
} from "./product-item-actions"
import { handleGetTaskInformationAction } from "./task-management-actions"
import {
  handleCalculateMathOperationAction,
  handleCreateListItemAction,
  handleGetListItemInformationAction,
  handleUpdateListItemAction,
  handleUpdateVariableAction,
} from "./data-storage-actions"
import {
  handleCreateSpaItemAction,
  handleDeleteSpaItemAction,
  handleGetSpaItemInformationAction,
  handleUpdateSpaItemAction,
} from "./workflow-automation-actions"
import {
  handleCreateCrmItemAction,
  handleCreateQrCodeAction,
  handleDeleteGenericCrmItemAction,
  handleGenerateCodeAction,
  handleGetCrmItemInformationAction,
  handleGetEmployeeInformationAction,
} from "./other-crm-actions"
import {
  handleCancelReservationAction,
  handleReserveResourceAction,
} from "./other-resource-actions"
import {
  addAutomationInternalChatMembers,
  createAutomationFeedPost,
  createAutomationInternalChat,
  resolveAutomationRecipients,
  sendAutomationInternalChatMessage,
  sendDirectEmployeeMessage,
  sendEmployeeEmail,
  sendEmployeeSms,
  AUTOMATION_NOTIFICATION_TYPE,
} from "./employee-alerts"
import type { ActionType } from "@/lib/types/automation"
import type { JsonValue } from "@/lib/shared/json"
import type { JsonValue as PrismaJsonValue } from "@prisma/client/runtime/client"
import type { z } from "zod"

const DIRECTION_OUT = "out"
const TASK_TYPE_CALL = "call"
const TIMELINE_ENTITY_TYPES = {
  deal: "deal",
  task: "task",
  conversation: "conversation",
} as const

// Bitim qatorini to'g'ridan-to'g'ri yozadigan amallar; qolganlari (bosqich, status, update_crm_item) keshni o'zi tozalaydi.
const DEAL_WRITE_ACTIONS: ReadonlySet<string> = new Set([
  "add_tag",
  "remove_tag",
  "assign_user",
  "assign_round_robin_online",
  "change_field",
  "change_responsible_person",
  "delete_crm_item",
])

// Vazifa yozadigan amallar: dashboarddagi vazifa kartalari va kalendar keshi eskirib qolmasin.
const TASK_WRITE_ACTIONS: ReadonlySet<string> = new Set([
  "create_task",
  "schedule_activity",
  "complete_task",
  "complete_deal_tasks",
  "make_call",
])

// Bulardan keyingi amal bitimni (va shablon qiymatlarini) qaytadan o'qiydi.
const DEAL_CONTEXT_CHANGING_ACTIONS: ReadonlySet<string> = new Set([
  ...DEAL_WRITE_ACTIONS,
  "change_stage",
  "change_pipeline",
  "update_crm_item",
  "delete_generic_crm_item",
  "validate_application_documents",
  "update_contact",
])

const delayedAutomationQueue = createQueue<DelayedAutomationJob>(DELAYED_AUTOMATION_QUEUE)
type AutomationTaskType = z.infer<typeof createTaskActionSchema>["type"]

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

type ActionSkipReason =
  | "no_recipients"
  | "owner_not_found"
  | "ad_provider_not_configured"
  | "lead_not_eligible"
  | "no_members"
  | "no_online_members"

export async function runAction(action: AutomationActionRecord, inputContext: AutomationContext) {
  let context = inputContext
  const parsedAction = validateActionConfig(action.type as ActionType, action.configJson)
  if (!parsedAction.success) {
    logger.warn({ type: action.type, actionId: action.id }, "[automation] invalid action config")
    await recordActionAudit(action, context, "invalid")
    return
  }

  try {
    // try ichida: bu yerdagi xato butun qoidani qayta ishga tushirib, oldingi xabarlarni takror yubormasin.
    context = await withStoredTemplateVars(action.configJson, inputContext)
    let skipReason: ActionSkipReason | undefined
    switch (action.type) {
      case "create_task":
        skipReason = await handleCreateTaskAction(parsedAction.data, context)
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
        skipReason = await handleAssignRoundRobinOnlineAction(parsedAction.data, context)
        break
      case "change_field":
        await handleChangeFieldAction(parsedAction.data, context)
        break
      case "complete_task":
        await handleCompleteTaskAction(parsedAction.data, context)
        break
      case "complete_deal_tasks":
        await handleCompleteDealTasksAction(parsedAction.data, context)
        break
      case "schedule_activity":
        skipReason = await handleScheduleActivityAction(parsedAction.data, context)
        break
      case "send_email":
        await handleSendEmailAction(parsedAction.data, context)
        break
      case "send_webhook":
        await handleSendWebhookAction(parsedAction.data, context, action.id)
        break
      case "send_message":
        await handleSendMessageAction(parsedAction.data, context)
        break
      case "send_whatsapp_message":
        await handleSendWhatsappMessageAction(parsedAction.data, context)
        break
      case "make_call":
        await handleMakeCallAction(parsedAction.data, context)
        break
      case "send_ad_event":
        skipReason = await handleSendAdEventAction(parsedAction.data, context)
        break
      case "send_sms":
        await handleSendSmsAction(parsedAction.data, context)
        break
      case "send_notification":
        skipReason = await handleSendNotificationAction(parsedAction.data, context, action.id)
        break
      case "add_timeline_comment":
        await handleAddTimelineCommentAction(parsedAction.data, context)
        break
      case "create_feed_post":
        await handleCreateFeedPostAction(parsedAction.data, context)
        break
      case "create_internal_chat":
        await handleCreateInternalChatAction(parsedAction.data, context)
        break
      case "add_internal_chat_members":
        await handleAddInternalChatMembersAction(parsedAction.data, context)
        break
      case "send_internal_chat_message":
        await handleSendInternalChatMessageAction(parsedAction.data, context)
        break
      case "send_direct_employee_message":
        await handleSendDirectEmployeeMessageAction(parsedAction.data, context)
        break
      case "send_employee_email":
        await handleSendEmployeeEmailAction(parsedAction.data, context)
        break
      case "send_employee_sms":
        await handleSendEmployeeSmsAction(parsedAction.data, context)
        break
      case "send_document_for_signature":
        await handleSendDocumentForSignatureAction(
          parsedAction.data as z.infer<typeof sendDocumentForSignatureActionSchema>,
          context
        )
        break
      case "create_document":
        await handleCreateDocumentAction(
          parsedAction.data as z.infer<typeof createDocumentActionSchema>,
          context
        )
        break
      case "update_entity_details":
        await handleUpdateEntityDetailsAction(
          parsedAction.data as z.infer<typeof updateEntityDetailsActionSchema>,
          context
        )
        break
      case "get_entity_details_values":
        await handleGetEntityDetailsValuesAction(
          parsedAction.data as z.infer<typeof getEntityDetailsValuesActionSchema>,
          context
        )
        break
      case "create_payment_link":
        await handleCreatePaymentLinkAction(
          parsedAction.data as z.infer<typeof createPaymentLinkActionSchema>,
          context
        )
        break
      case "process_auto_payment":
        await handleProcessAutoPaymentAction(
          parsedAction.data as z.infer<typeof processAutoPaymentActionSchema>,
          context
        )
        break
      case "get_payment_information":
        await handleGetPaymentInformationAction(
          parsedAction.data as z.infer<typeof getPaymentInformationActionSchema>,
          context
        )
        break
      case "create_payment_resource":
        await handleCreatePaymentResourceAction(
          parsedAction.data as z.infer<typeof createPaymentResourceActionSchema>,
          context
        )
        break
      case "get_product_item_information":
        await handleGetProductItemInformationAction(
          parsedAction.data as z.infer<typeof getProductItemInformationActionSchema>,
          context
        )
        break
      case "create_repeat_lead":
        await handleCreateRepeatLeadAction(
          parsedAction.data as z.infer<typeof createRepeatLeadActionSchema>,
          context
        )
        break
      case "copy_deal":
        await handleCopyDealAction(
          parsedAction.data as z.infer<typeof copyDealActionSchema>,
          context
        )
        break
      case "update_crm_item":
        await handleUpdateCrmItemAction(
          parsedAction.data as z.infer<typeof updateCrmItemActionSchema>,
          context
        )
        break
      case "change_observers":
        await handleChangeObserversAction(
          parsedAction.data as z.infer<typeof changeObserversActionSchema>,
          context
        )
        break
      case "change_responsible_person":
        await handleChangeResponsiblePersonAction(
          parsedAction.data as z.infer<typeof changeResponsiblePersonActionSchema>,
          context
        )
        break
      case "change_stage":
        await handleChangeStageAction(
          parsedAction.data as z.infer<typeof changeStageActionSchema>,
          context
        )
        break
      case "change_pipeline":
        await handleChangePipelineAction(
          parsedAction.data as z.infer<typeof changePipelineActionSchema>,
          context
        )
        break
      case "delete_crm_item":
        await handleDeleteCrmItemAction(
          parsedAction.data as z.infer<typeof deleteCrmItemActionSchema>,
          context
        )
        break
      case "update_contact":
        await handleUpdateContactAction(
          parsedAction.data as z.infer<typeof updateContactActionSchema>,
          context
        )
        break
      case "update_company":
        await handleUpdateCompanyAction(
          parsedAction.data as z.infer<typeof updateCompanyActionSchema>,
          context
        )
        break
      case "add_customer_to_exceptions":
        await handleAddCustomerToExceptionsAction(
          parsedAction.data as z.infer<typeof addCustomerToExceptionsActionSchema>,
          context
        )
        break
      case "add_product_item":
        await handleAddProductItemAction(
          parsedAction.data as z.infer<typeof addProductItemActionSchema>,
          context
        )
        break
      case "copy_or_move_product_items":
        await handleCopyOrMoveProductItemsAction(
          parsedAction.data as z.infer<typeof copyOrMoveProductItemsActionSchema>,
          context
        )
        break
      case "delete_product_items":
        await handleDeleteProductItemsAction(
          parsedAction.data as z.infer<typeof deleteProductItemsActionSchema>,
          context
        )
        break
      case "get_task_information":
        await handleGetTaskInformationAction(
          parsedAction.data as z.infer<typeof getTaskInformationActionSchema>,
          context
        )
        break
      case "create_list_item":
        await handleCreateListItemAction(
          parsedAction.data as z.infer<typeof createListItemActionSchema>,
          context
        )
        break
      case "update_list_item":
        await handleUpdateListItemAction(
          parsedAction.data as z.infer<typeof updateListItemActionSchema>,
          context
        )
        break
      case "get_list_item_information":
        await handleGetListItemInformationAction(
          parsedAction.data as z.infer<typeof getListItemInformationActionSchema>,
          context
        )
        break
      case "calculate_math_operation":
        await handleCalculateMathOperationAction(
          parsedAction.data as z.infer<typeof calculateMathOperationActionSchema>,
          context
        )
        break
      case "update_variable":
        await handleUpdateVariableAction(
          parsedAction.data as z.infer<typeof updateVariableActionSchema>,
          context
        )
        break
      case "create_spa_item":
        await handleCreateSpaItemAction(
          parsedAction.data as z.infer<typeof createSpaItemActionSchema>,
          context
        )
        break
      case "update_spa_item":
        await handleUpdateSpaItemAction(
          parsedAction.data as z.infer<typeof updateSpaItemActionSchema>,
          context
        )
        break
      case "get_spa_item_information":
        await handleGetSpaItemInformationAction(
          parsedAction.data as z.infer<typeof getSpaItemInformationActionSchema>,
          context
        )
        break
      case "delete_spa_item":
        await handleDeleteSpaItemAction(
          parsedAction.data as z.infer<typeof deleteSpaItemActionSchema>,
          context
        )
        break
      case "create_qr_code":
        await handleCreateQrCodeAction(
          parsedAction.data as z.infer<typeof createQrCodeActionSchema>,
          context
        )
        break
      case "create_crm_item":
        await handleCreateCrmItemAction(
          parsedAction.data as z.infer<typeof createCrmItemActionSchema>,
          context
        )
        break
      case "get_crm_item_information":
        await handleGetCrmItemInformationAction(
          parsedAction.data as z.infer<typeof getCrmItemInformationActionSchema>,
          context
        )
        break
      case "delete_generic_crm_item":
        await handleDeleteGenericCrmItemAction(
          parsedAction.data as z.infer<typeof deleteGenericCrmItemActionSchema>,
          context
        )
        break
      case "get_employee_information":
        await handleGetEmployeeInformationAction(
          parsedAction.data as z.infer<typeof getEmployeeInformationActionSchema>,
          context
        )
        break
      case "reserve_resource":
        await handleReserveResourceAction(
          parsedAction.data as z.infer<typeof reserveResourceActionSchema>,
          context
        )
        break
      case "cancel_reservation":
        await handleCancelReservationAction(
          parsedAction.data as z.infer<typeof cancelReservationActionSchema>,
          context
        )
        break
      case "generate_code":
        await handleGenerateCodeAction(
          parsedAction.data as z.infer<typeof generateCodeActionSchema>,
          context
        )
        break
      case "wait_delay":
        await handleWaitDelayAction(parsedAction.data, context)
        break
      case "validate_application_documents":
        await handleValidateApplicationDocumentsAction(
          parsedAction.data as z.infer<typeof validateApplicationDocumentsActionSchema>,
          context
        )
        break
      case "send_telegram_to_employee":
        skipReason = await handleSendTelegramToEmployeeAction(
          parsedAction.data as z.infer<typeof sendTelegramToEmployeeActionSchema>,
          context
        )
        break
      default:
        logger.warn({ type: action.type, actionId: action.id }, "[automation] unknown action type")
        await recordActionAudit(action, context, "skipped")
        return
    }

    if (DEAL_WRITE_ACTIONS.has(action.type)) {
      await invalidateDealCaches(context.ctx.workspaceId, [context.deal.id], [context.deal.pipelineId])
    } else if (TASK_WRITE_ACTIONS.has(action.type)) {
      await bumpDashboardCacheVersion(context.ctx.workspaceId)
    }

    if (skipReason) {
      // Qolgan sabablarni amalning o'zi tarixga yozadi
      if (skipReason === "no_recipients") {
        await recordTimelineEvent({
          workspaceId: action.workspaceId,
          entityType: TIMELINE_ENTITY_TYPES.deal,
          entityId: context.deal.id,
          type: "automation.skipped",
          payload: { actionType: action.type, ruleId: action.ruleId, reason: skipReason, via: "automation" },
        })
      }
      await recordActionAudit(action, context, "skipped", undefined, { reason: skipReason })
      return
    }

    await recordActionAudit(action, context, "success")
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : "Unknown error"
    const reason = toTimelineReason(errorMessage)
    logger.error({ actionType: action.type, actionId: action.id, error: errorMessage }, "[automation] action failed")

    broadcastToWorkspace(action.workspaceId, {
      type: "automation.error",
      payload: {
        actionType: action.type,
        error: reason,
        dealId: context.deal.id,
        ruleId: action.ruleId,
      },
    })

    if (!(error instanceof ReportedActionError)) {
      await recordTimelineEvent({
        workspaceId: action.workspaceId,
        entityType: TIMELINE_ENTITY_TYPES.deal,
        entityId: context.deal.id,
        type: "automation.failed",
        payload: {
          actionType: action.type,
          actionId: action.id,
          ruleId: action.ruleId,
          error: reason,
          via: "automation",
        },
      })
    }

    await recordActionAudit(action, context, "failed", errorMessage)
  }
}

export async function runActionsSequentially(
  actions: AutomationActionRecord[],
  inputContext: AutomationContext,
  startIndex: number = 0
) {
  // {{contact.name}}, {{owner.name}}, {{deal.title}} kabi tokenlar uchun qiymatlarni bir marta yuklaymiz.
  let context = await withDealTemplateVars(
    actions.slice(startIndex).map((action) => action.configJson),
    inputContext
  )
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

    const remaining = actions.slice(index + 1)
    if (remaining.length > 0 && DEAL_CONTEXT_CHANGING_ACTIONS.has(action.type)) {
      const deal = await reloadDealContext(context.deal)
      if (deal.deletedAt) return
      context = await withDealTemplateVars(remaining.map((next) => next.configJson), { ...context, deal })
    }
  }
}

async function scheduleDelayedContinuation(
  action: AutomationActionRecord,
  config: z.infer<typeof waitDelayActionSchema>,
  context: AutomationContext,
  resumeFromIndex: number
) {
  if (resumeFromIndex < 0) return

  const stageChangedAt = toIsoString(context.deal.stageChangedAt)
  // Bosqichga qayta kirish (stageChangedAt) yangi kechikishni rejalashtirishga ruxsat beradi (S24).
  const idempotencyKey = [
    context.rule.id,
    context.deal.id,
    action.id,
    context.deal.stageId,
    resumeFromIndex,
    ...(stageChangedAt ? [stageChangedAt] : []),
  ].join(":")
  const lockKey = `automation:wait-delay:${idempotencyKey}`
  const ttlSeconds = Math.max(3_600, config.delayMinutes * 60 + 86_400)
  const lockAcquired = await redis.set(lockKey, "scheduled", { ex: ttlSeconds, nx: true })
  if (!lockAcquired) {
    await recordActionAudit(action, context, "skipped", undefined, { reason: "duplicate_delay" })
    return
  }

  const chain = getActiveAutomationChain()
  const job: DelayedAutomationJob = {
    workspaceId: context.rule.workspaceId,
    dealId: context.deal.id,
    ruleId: context.rule.id,
    expectedStageId: context.deal.stageId,
    resumeFromIndex,
    scheduledByActionId: action.id,
    delayMinutes: config.delayMinutes,
    idempotencyKey,
    ...(stageChangedAt ? { expectedStageChangedAt: stageChangedAt } : {}),
    // Kutishdan keyingi javob ham robotni ishga tushirgan suhbatga boradi.
    ...("conversationId" in context.ctx && context.ctx.conversationId
      ? { conversationId: context.ctx.conversationId }
      : {}),
    // Zanjir chuqurligi kechikish orqali ham saqlanadi (sekin rekursiyani cheklash uchun).
    ...(chain ? { automationDepth: Math.max(0, chain.depth - 1), originRuleId: chain.originRuleId } : {}),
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
  if (deal.deletedAt) {
    logger.info({ dealId: deal.id, ruleId: rule.id }, "[automation] delayed continuation skipped: deal deleted")
    return
  }
  if (deal.stageId !== job.expectedStageId) {
    logger.info(
      { dealId: deal.id, expectedStageId: job.expectedStageId, currentStageId: deal.stageId },
      "[automation] delayed continuation skipped because stage changed"
    )
    return
  }
  // Bitim bosqichdan chiqib qayta kirgan bo'lsa — bu kechikish eski kirishga tegishli (S24).
  const currentStageChangedAt = toIsoString(deal.stageChangedAt)
  if (
    typeof job.expectedStageChangedAt === "string" &&
    currentStageChangedAt &&
    currentStageChangedAt !== job.expectedStageChangedAt
  ) {
    logger.info(
      { dealId: deal.id, ruleId: rule.id },
      "[automation] delayed continuation skipped because stage was re-entered"
    )
    return
  }

  // Qoida tahrirlansa amallar qayta yaratiladi (yangi ID'lar) — resumeFromIndex eskirgan bo'lishi
  // mumkin. Davom etish nuqtasini rejalashtirgan wait_delay amalining ID'si orqali aniqlaymiz.
  const actions = rule.actions.map((action) => ({
    ...action,
    configJson: toSharedJsonValue(action.configJson),
  }))
  const scheduledIndex = job.scheduledByActionId
    ? actions.findIndex((action) => action.id === job.scheduledByActionId)
    : -1
  let resumeFromIndex = job.resumeFromIndex
  if (scheduledIndex >= 0) {
    resumeFromIndex = scheduledIndex + 1
  } else {
    const legacyDelayAction = actions[job.resumeFromIndex - 1]
    const isLegacyIndexValid = legacyDelayAction?.type === "wait_delay"
    if (!isLegacyIndexValid) {
      logger.info(
        { dealId: deal.id, ruleId: rule.id, scheduledByActionId: job.scheduledByActionId },
        "[automation] delayed continuation skipped because rule actions changed"
      )
      return
    }
  }

  const event: AppEvent = {
    name: "automation.wait_delay_resumed",
    workspaceId: job.workspaceId,
    entityType: TIMELINE_ENTITY_TYPES.deal,
    entityId: deal.id,
    payload: {
      ruleId: rule.id,
      resumeFromIndex,
      scheduledByActionId: job.scheduledByActionId,
      ...(typeof job.automationDepth === "number" && job.automationDepth > 0
        ? { automationDepth: job.automationDepth }
        : {}),
      ...(typeof job.originRuleId === "string" ? { originRuleId: job.originRuleId } : {}),
    },
  }

  const typedRule = toAutomationRuleRecord(rule)
  await runInAutomationChain({ triggerPayload: event.payload, ruleId: rule.id }, () =>
    runActionsSequentially(
      actions,
      {
        ctx: {
          workspaceId: job.workspaceId,
          dealId: deal.id,
          stageId: deal.stageId,
          event,
          ...(typeof job.conversationId === "string" ? { conversationId: job.conversationId } : {}),
        },
        rule: typedRule,
        deal: buildDealContext({
          id: deal.id,
          workspaceId: deal.workspaceId,
          stageId: deal.stageId,
          pipelineId: deal.pipelineId,
          contactId: deal.contactId,
          ownerId: deal.ownerId,
          tags: deal.tags ?? [],
          stageChangedAt: deal.stageChangedAt ?? null,
          deletedAt: deal.deletedAt ?? null,
          status: deal.status ?? null,
          closedAt: deal.closedAt ?? null,
        }),
      },
      resumeFromIndex
    )
  )
}

async function handleCreateTaskAction(
  config: z.infer<typeof createTaskActionSchema>,
  { ctx, deal }: AutomationContext
): Promise<ActionSkipReason | undefined> {
  const task = await createDealTask({
    workspaceId: ctx.workspaceId,
    deal,
    type: config.type ?? TASK_TYPE_CALL,
    title: config.title ? renderAutomationTemplate(config.title, deal) : undefined,
    description: config.description ? renderAutomationTemplate(config.description, deal) : undefined,
    dueInMinutes: config.dueInMinutes,
    reminderInMinutes: config.reminderInMinutes,
    ownerId: await resolveWorkspaceOwnerId(ctx.workspaceId, config.ownerId, deal.ownerId),
  })
  if (!task) return recordTaskSkipped(ctx.workspaceId, deal.id)

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_TYPES.task,
    entityId: task.id,
    type: "task.created",
    payload: {
      via: "automation",
      dealId: deal.id,
      stageId: deal.stageId,
      pipelineId: deal.pipelineId,
      type: task.type,
      dueAt: task.dueAt,
      ownerId: task.ownerId,
    },
  })
}

/** Mas'uli yo'q bitimda vazifa yaratilmaydi — sababi bitim tarixida ko'rinsin. */
async function recordTaskSkipped(workspaceId: string, dealId: string): Promise<ActionSkipReason> {
  await recordTimelineEvent({
    workspaceId,
    entityType: TIMELINE_ENTITY_TYPES.deal,
    entityId: dealId,
    type: "automation.task_skipped",
    payload: { reason: "owner_not_found", via: "automation" },
  })
  return "owner_not_found"
}

/**
 * Konfiguratsiyadagi xodim ID workspace a'zosi bo'lishi shart (S25) — aks holda
 * bitim mas'uliga qaytamiz (u ham a'zo bo'lmasa — null, amal o'tkazib yuboriladi).
 */
async function resolveWorkspaceOwnerId(
  workspaceId: string,
  configuredOwnerId: string | null | undefined,
  fallbackOwnerId: string | null
): Promise<string | null> {
  const candidates = [configuredOwnerId, fallbackOwnerId].filter(
    (value): value is string => typeof value === "string" && value.length > 0
  )
  for (const userId of candidates) {
    const member = await prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
      select: { userId: true },
    })
    if (member) return member.userId
    logger.warn({ workspaceId, userId }, "[automation] configured user is not a workspace member, ignored")
  }
  return null
}

function toIsoString(value: Date | string | null | undefined): string | null {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

function minutesFromNow(minutes: number | undefined): Date {
  const safeMinutes = typeof minutes === "number" && Number.isFinite(minutes) ? minutes : 0
  return new Date(Date.now() + safeMinutes * 60_000)
}

function buildReminderAt(dueAt: Date, reminderInMinutes: number | undefined): Date | undefined {
  if (typeof reminderInMinutes !== "number" || !Number.isFinite(reminderInMinutes)) return undefined
  const reminderAt = new Date(dueAt.getTime() - reminderInMinutes * 60_000)
  return reminderAt.getTime() < Date.now() ? new Date() : reminderAt
}

async function createDealTask(input: {
  workspaceId: string
  deal: DealContext
  type: AutomationTaskType
  title?: string
  description?: string
  dueInMinutes?: number
  reminderInMinutes?: number
  ownerId: string | null
}) {
  if (!input.ownerId) return null
  const dueAt = minutesFromNow(input.dueInMinutes)
  const task = await prisma.task.create({
    data: {
      workspaceId: input.workspaceId,
      type: input.type,
      title: input.title,
      description: input.description,
      dueAt,
      reminderAt: buildReminderAt(dueAt, input.reminderInMinutes),
      contactId: input.deal.contactId ?? undefined,
      dealId: input.deal.id,
      ownerId: input.ownerId,
    },
  })
  await notifyTaskOwner({ ...task, workspaceId: input.workspaceId, ownerId: input.ownerId })
  return task
}

function notifyTaskOwner(task: { id: string; title: string | null; workspaceId: string; ownerId: string }) {
  return taskService.notifyTaskAssignment({
    workspaceId: task.workspaceId,
    taskId: task.id,
    title: task.title || "Yangi vazifa",
    userIds: [task.ownerId],
  })
}

async function handleAddTagAction(config: z.infer<typeof addTagActionSchema>, { deal }: AutomationContext) {
  const { tags: existing = [] } = await reloadDealContext(deal)
  if (existing.includes(config.tag)) return

  await prisma.deal.update({
    where: { id: deal.id, workspaceId: deal.workspaceId },
    data: { tags: [...existing, config.tag] },
  })
}

async function handleRemoveTagAction(config: z.infer<typeof removeTagActionSchema>, { deal }: AutomationContext) {
  const { tags: existing = [] } = await reloadDealContext(deal)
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

  if (deal.ownerId !== config.userId) {
    await emitEvent({
      name: "deal.owner_changed",
      workspaceId: ctx.workspaceId,
      entityType: TIMELINE_ENTITY_TYPES.deal,
      entityId: deal.id,
      payload: { dealId: deal.id, fromUserId: deal.ownerId, toUserId: config.userId, via: "automation" },
    })
  }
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
): Promise<ActionSkipReason | undefined> {
  const targetOrgUnitId = await resolveRoundRobinOrgUnitId(
    ctx.workspaceId,
    config.orgUnitId,
    deal.pipelineId
  )
  const skip = async (reason: ActionSkipReason) => {
    await recordTimelineEvent({
      workspaceId: ctx.workspaceId,
      entityType: TIMELINE_ENTITY_TYPES.deal,
      entityId: deal.id,
      type: "automation.round_robin_skipped",
      payload: { roleName: config.roleName, orgUnitId: targetOrgUnitId, reason, via: "automation" },
    })
    return reason
  }

  // Lid robotidagi kabi: mas'uli bor bitim egasidan olinmaydi
  if ((await reloadDealContext(deal)).ownerId) return skip("lead_not_eligible")

  const members = await prisma.workspaceMember.findMany({
    where: {
      workspaceId: ctx.workspaceId,
      ...(targetOrgUnitId ? { orgUnitId: targetOrgUnitId } : {}),
      role: "custom",
      customRole: {
        is: {
          name: {
            equals: config.roleName,
            mode: "insensitive",
          },
        },
      },
      user: {
        is: {
          isAdmin: false,
        },
      },
    },
    select: {
      id: true,
      userId: true,
      lastAssignedAt: true,
      createdAt: true,
    },
    // Postgres ASC'da NULL oxirida turadi: hali navbat olmagan xodim birinchi bo'lishi kerak.
    orderBy: [{ lastAssignedAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }],
  })

  if (members.length === 0) return skip("no_members")

  const eligibleMembers = config.requireOnline
    ? await filterOnlineMembers(ctx.workspaceId, members)
    : members
  const selectedMember = eligibleMembers[0] ?? null

  if (!selectedMember) return skip("no_online_members")

  const assigned = await prisma.$transaction(async (tx) => {
    // ownerId: null sharti: shu orada boshqa robot yoki xodim biriktirgan mas'ul ustidan yozilmasin
    const { count } = await tx.deal.updateMany({
      where: { id: deal.id, workspaceId: ctx.workspaceId, ownerId: null },
      data: {
        ownerId: selectedMember.userId,
        ...(targetOrgUnitId ? { orgUnitId: targetOrgUnitId } : {}),
      },
    })
    if (count === 0) return false
    await tx.workspaceMember.update({
      where: { id: selectedMember.id },
      data: { lastAssignedAt: new Date() },
    })
    return true
  })
  if (!assigned) return skip("lead_not_eligible")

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

  await emitEvent({
    name: "deal.owner_changed",
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_TYPES.deal,
    entityId: deal.id,
    payload: { dealId: deal.id, fromUserId: null, toUserId: selectedMember.userId, via: "automation" },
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
      updatedAt: { gte: presenceOnlineSince(new Date()) },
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
    const move = await moveDealToStage({
      workspaceId: ctx.workspaceId,
      dealId: deal.id,
      stageId: String(config.value),
    })
    if (!move) return

    const payload = { ...move, via: "automation" }
    await recordTimelineEvent({
      workspaceId: ctx.workspaceId,
      entityType: TIMELINE_ENTITY_TYPES.deal,
      entityId: deal.id,
      type: "deal.stage_changed",
      payload,
    })

    await emitEvent({
      name: "deal.stage_changed",
      workspaceId: ctx.workspaceId,
      entityType: TIMELINE_ENTITY_TYPES.deal,
      entityId: deal.id,
      payload,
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
    if (deal.ownerId !== String(config.value)) {
      await emitEvent({
        name: "deal.owner_changed",
        workspaceId: ctx.workspaceId,
        entityType: TIMELINE_ENTITY_TYPES.deal,
        entityId: deal.id,
        payload: { dealId: deal.id, fromUserId: deal.ownerId, toUserId: String(config.value), via: "automation" },
      })
    }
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
    await changeDealStatus(ctx.workspaceId, deal.id, String(config.value))
  }
}

async function handleCompleteTaskAction(config: z.infer<typeof completeTaskActionSchema>, { ctx }: AutomationContext) {
  const task = await prisma.task.findFirst({ where: { id: config.taskId, workspaceId: ctx.workspaceId } })
  if (!task || task.isDone) return

  const updated = await prisma.task.update({
    where: { id: task.id },
    data: { isDone: true, doneAt: new Date() },
  })
  await markRemindersRead([task.id], ctx.workspaceId)

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_TYPES.task,
    entityId: updated.id,
    type: "task.completed",
    payload: { via: "automation" },
  })
}

type DealTaskRow = {
  id: string
  title: string | null
  type: string
  ownerId: string
}

type JsonRecord = { [key: string]: PrismaJsonValue }

function isJsonRecord(value: PrismaJsonValue): value is JsonRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function getJsonString(record: JsonRecord, key: string): string | null {
  const value = record[key]
  return typeof value === "string" && value.length > 0 ? value : null
}

async function filterAutomationCreatedTasks(
  workspaceId: string,
  tasks: DealTaskRow[],
  deal: DealContext,
  config: z.infer<typeof completeDealTasksActionSchema>
): Promise<DealTaskRow[]> {
  if (tasks.length === 0) return []

  const events = await prisma.timelineEvent.findMany({
    where: {
      workspaceId,
      entityType: TIMELINE_ENTITY_TYPES.task,
      entityId: { in: tasks.map((task) => task.id) },
      type: "task.created",
    },
    select: {
      entityId: true,
      payloadJson: true,
    },
  })

  const matchingTaskIds = new Set(
    events
      .filter((event) => {
        if (!isJsonRecord(event.payloadJson)) return false
        if (getJsonString(event.payloadJson, "via") !== "automation") return false
        if (getJsonString(event.payloadJson, "dealId") !== deal.id) return false
        if (config.pipelineId && getJsonString(event.payloadJson, "pipelineId") !== config.pipelineId) return false
        if (config.stageId && getJsonString(event.payloadJson, "stageId") !== config.stageId) return false
        return true
      })
      .map((event) => event.entityId)
  )

  return tasks.filter((task) => matchingTaskIds.has(task.id))
}

async function handleCompleteDealTasksAction(
  config: z.infer<typeof completeDealTasksActionSchema>,
  { ctx, deal }: AutomationContext
) {
  const tasks = await prisma.task.findMany({
    where: {
      workspaceId: ctx.workspaceId,
      dealId: deal.id,
      deletedAt: null,
      isDone: false,
      ...(config.taskType ? { type: config.taskType } : {}),
      ...(config.ownerId ? { ownerId: config.ownerId } : {}),
    },
    select: {
      id: true,
      title: true,
      type: true,
      ownerId: true,
    },
    take: 100,
  })

  const shouldUseCreationFilter = config.onlyAutomationTasks || Boolean(config.pipelineId) || Boolean(config.stageId)
  const targetTasks = shouldUseCreationFilter
    ? await filterAutomationCreatedTasks(ctx.workspaceId, tasks, deal, config)
    : tasks
  if (targetTasks.length === 0) return

  const completedAt = new Date()
  await prisma.task.updateMany({
    where: {
      workspaceId: ctx.workspaceId,
      id: { in: targetTasks.map((task) => task.id) },
      isDone: false,
    },
    data: {
      isDone: true,
      doneAt: completedAt,
    },
  })
  await markRemindersRead(targetTasks.map((task) => task.id), ctx.workspaceId)

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_TYPES.deal,
    entityId: deal.id,
    type: "automation.deal_tasks_completed",
    payload: {
      taskIds: targetTasks.map((task) => task.id),
      count: targetTasks.length,
      onlyAutomationTasks: config.onlyAutomationTasks,
      via: "automation",
    },
  })
}

async function handleScheduleActivityAction(
  config: z.infer<typeof scheduleActivityActionSchema>,
  { ctx, deal }: AutomationContext
): Promise<ActionSkipReason | undefined> {
  const task = await createDealTask({
    workspaceId: ctx.workspaceId,
    deal,
    type: config.type,
    title: renderAutomationTemplate(config.title, deal),
    description: config.description ? renderAutomationTemplate(config.description, deal) : undefined,
    dueInMinutes: config.dueInMinutes,
    reminderInMinutes: config.reminderInMinutes,
    ownerId: await resolveWorkspaceOwnerId(ctx.workspaceId, config.ownerId, deal.ownerId),
  })
  if (!task) return recordTaskSkipped(ctx.workspaceId, deal.id)

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_TYPES.deal,
    entityId: deal.id,
    type: "automation.activity_scheduled",
    payload: {
      taskId: task.id,
      type: task.type,
      title: task.title,
      dueAt: task.dueAt,
      reminderAt: task.reminderAt ?? null,
      stageId: deal.stageId,
      pipelineId: deal.pipelineId,
      via: "automation",
    },
  })
}

async function handleSendEmailAction(config: z.infer<typeof sendEmailActionSchema>, { ctx, deal }: AutomationContext) {
  const subject = config.subject ? renderAutomationTemplate(config.subject, deal) : ""
  const body = renderAutomationTemplate(config.body, deal)
  // HTML versiyada mijoz kiritgan qiymatlar (ism va h.k.) escape qilinadi.
  const htmlBody = textToEmailHtml(renderAutomationTemplate(config.body, deal, { escapeHtml: true }))
  const fallbackContactEmail = deal.contactId
    ? (
        await prisma.contact.findFirst({
          where: { id: deal.contactId, workspaceId: ctx.workspaceId },
          select: { email: true },
        })
      )?.email
    : null

  const recipient = renderAutomationTemplate(config.to ?? "", deal).trim() || fallbackContactEmail

  if (!recipient) {
    const reason = "No recipient email provided"
    await recordTimelineEvent({
      workspaceId: ctx.workspaceId,
      entityType: TIMELINE_ENTITY_TYPES.deal,
      entityId: deal.id,
      type: "automation.email_failed",
      payload: {
        subject,
        preview: body.slice(0, 120),
        delivered: false,
        reason,
        via: "automation",
      },
    })
    throw new ReportedActionError(reason)
  }

  const trackedHtml = buildTrackedEmailHtml({
    html: htmlBody,
    workspaceId: ctx.workspaceId,
    dealId: deal.id,
    contactId: deal.contactId,
    recipient,
  })

  const result = await sendWorkspaceEmail({
    workspaceId: ctx.workspaceId,
    to: recipient,
    subject,
    text: body,
    html: trackedHtml,
  })

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_TYPES.deal,
    entityId: deal.id,
    type: result.success ? "automation.email_sent" : "automation.email_failed",
    payload: {
      to: recipient,
      subject,
      preview: body.slice(0, 120),
      delivered: result.success,
      accountId: result.success ? result.accountId : result.accountId ?? null,
      reason: result.success ? undefined : toTimelineReason(result.error, "email_send_failed"),
      via: "automation",
    },
  })

  if (!result.success) throw new ReportedActionError(result.error)

  await emitEvent({
    name: "email.outbound_sent",
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_TYPES.deal,
    entityId: deal.id,
    payload: {
      to: recipient,
      subject: subject || null,
      via: "automation",
    },
  })
}

async function handleSendWebhookAction(
  config: z.infer<typeof sendWebhookActionSchema>,
  { ctx, deal, rule }: AutomationContext,
  actionId: string
) {
  // Secret Redis job'iga ko'chirilmaydi (S12): yetkazish vaqtida AutomationAction.configJson'dan o'qiladi.
  const delivery = {
    subscriptionId: `automation:${rule.id}:${actionId}`,
    url: config.url,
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

/** Xabar yuborib bo'ladigan kanallar (SIP/Utel qo'ng'iroq yozuvlari emas). */
const MESSAGE_PROVIDERS: Provider[] = ["telegram", "whatsapp", "instagram", "facebook", "tiktok", "httpsms"]

/** Robotni ishga tushirgan suhbat; bo'lmasa bitimga bog'langani; u ham bo'lmasa bitim kontaktining oxirgi suhbati. */
async function findDealMessageConversation(input: {
  workspaceId: string
  deal: DealContext
  conversationId?: string
  provider?: Provider
}) {
  const findLatest = (link: { id: string } | { dealId: string } | { contactId: string }) =>
    prisma.conversation.findFirst({
      where: {
        ...link,
        workspaceId: input.workspaceId,
        deletedAt: null,
        blockedAt: null,
        channelAccount: {
          provider: input.provider ?? { in: MESSAGE_PROVIDERS },
          status: { not: "disconnected" },
        },
      },
      orderBy: { lastMessageAt: { sort: "desc", nulls: "last" } },
    })

  return (
    (input.conversationId ? await findLatest({ id: input.conversationId }) : null) ??
    (await findLatest({ dealId: input.deal.id })) ??
    (input.deal.contactId ? await findLatest({ contactId: input.deal.contactId }) : null)
  )
}

async function enqueueDealConversationMessage(input: {
  workspaceId: string
  deal: DealContext
  conversationId?: string
  body: string
  provider?: "telegram" | "whatsapp" | "instagram" | "facebook" | "tiktok"
  missingTimelineType: string
  enqueuedTimelineType: string
}) {
  const conversation = await findDealMessageConversation(input)

  if (!conversation) {
    logger.warn(
      { dealId: input.deal.id, provider: input.provider },
      "[automation] no conversation found for deal"
    )
    await recordTimelineEvent({
      workspaceId: input.workspaceId,
      entityType: TIMELINE_ENTITY_TYPES.deal,
      entityId: input.deal.id,
      type: input.missingTimelineType,
      payload: {
        provider: input.provider ?? null,
        reason: "conversation_not_found",
        via: "automation",
      },
    })
    return
  }

  const message = await prisma.message.create({
    data: {
      workspaceId: input.workspaceId,
      conversationId: conversation.id,
      direction: DIRECTION_OUT,
      text: renderAutomationTemplate(input.body, input.deal),
      status: "pending",
    },
  })

  await enqueueOutboundMessage({
    workspaceId: input.workspaceId,
    conversationId: conversation.id,
    messageId: message.id,
  })

  await recordTimelineEvent({
    workspaceId: input.workspaceId,
    entityType: TIMELINE_ENTITY_TYPES.conversation,
    entityId: conversation.id,
    type: input.enqueuedTimelineType,
    payload: { messageId: message.id, provider: input.provider ?? null, via: "automation" },
  })
}

async function handleSendMessageAction(
  config: z.infer<typeof sendMessageActionSchema>,
  { ctx, deal }: AutomationContext
) {
  await enqueueDealConversationMessage({
    workspaceId: ctx.workspaceId,
    deal,
    conversationId: "conversationId" in ctx ? ctx.conversationId : undefined,
    body: config.body,
    provider: config.provider,
    missingTimelineType: "automation.message_skipped",
    enqueuedTimelineType: "automation.message_enqueued",
  })
}

async function handleSendWhatsappMessageAction(
  config: z.infer<typeof sendWhatsappMessageActionSchema>,
  { ctx, deal }: AutomationContext
) {
  await enqueueDealConversationMessage({
    workspaceId: ctx.workspaceId,
    deal,
    conversationId: "conversationId" in ctx ? ctx.conversationId : undefined,
    body: config.body,
    provider: "whatsapp",
    missingTimelineType: "automation.whatsapp_message_skipped",
    enqueuedTimelineType: "automation.whatsapp_message_enqueued",
  })
}

async function handleMakeCallAction(
  config: z.infer<typeof makeCallActionSchema>,
  { ctx, deal }: AutomationContext
) {
  const originateResult = await originateSipCall({
    workspaceId: ctx.workspaceId,
    dealId: deal.id,
    phone: config.phone,
  })

  if (originateResult.success) {
    await recordTimelineEvent({
      workspaceId: ctx.workspaceId,
      entityType: TIMELINE_ENTITY_TYPES.deal,
      entityId: deal.id,
      type: "automation.call_started",
      payload: {
        accountId: originateResult.accountId,
        externalCallId: originateResult.externalCallId,
        provider: originateResult.provider,
        phone: config.phone ?? null,
        script: config.script ? renderAutomationTemplate(config.script, deal) : null,
        via: "automation",
      },
    })
    return
  }

  const ownerId = await resolveWorkspaceOwnerId(ctx.workspaceId, config.ownerId, deal.ownerId)
  if (!ownerId) {
    await recordTimelineEvent({
      workspaceId: ctx.workspaceId,
      entityType: TIMELINE_ENTITY_TYPES.deal,
      entityId: deal.id,
      type: "automation.call_skipped",
      payload: {
        reason: "owner_not_found",
        phone: config.phone ?? null,
        via: "automation",
      },
    })
    return
  }

  const dueInMinutes =
    typeof config.dueInMinutes === "number" && Number.isFinite(config.dueInMinutes)
      ? config.dueInMinutes
      : 0
  const dueAt = new Date(Date.now() + dueInMinutes * 60_000)
  const task = await prisma.task.create({
    data: {
      workspaceId: ctx.workspaceId,
      type: TASK_TYPE_CALL,
      dueAt,
      contactId: deal.contactId ?? undefined,
      dealId: deal.id,
      ownerId,
      title: "Mijozga qo‘ng‘iroq qilish",
      description: config.script ? renderAutomationTemplate(config.script, deal) : undefined,
    },
  })
  await notifyTaskOwner({ ...task, workspaceId: ctx.workspaceId, ownerId })

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_TYPES.deal,
    entityId: deal.id,
    type: "automation.call_task_created",
      payload: {
        taskId: task.id,
        phone: config.phone ?? null,
        dueAt,
        providerStatus: originateResult.reason,
        providerDetail: originateResult.detail ?? null,
        via: "automation",
      },
    })
}

/** Reklama tizimiga ulanish hali yo'q: "yuborildi" deb yozmasdan, sababi bilan o'tkazib yuboramiz. */
async function handleSendAdEventAction(
  config: z.infer<typeof sendAdEventActionSchema>,
  { ctx, deal }: AutomationContext
): Promise<ActionSkipReason> {
  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_TYPES.deal,
    entityId: deal.id,
    type: "automation.ad_event_skipped",
    payload: {
      eventName: config.eventName,
      platform: config.platform,
      reason: "ad_provider_not_configured",
      via: "automation",
    },
  })
  return "ad_provider_not_configured"
}

/**
 * Mijozga SMS (S14): workspace'ning o'z httpSMS akkaunti orqali yuboriladi
 * (platforma HTTPSMS_* env kalitlari ishlatilmaydi). Telefon bo'sh bo'lsa —
 * {{contact.phone}}. Muvaffaqiyatsizlik timeline'da "automation.sms_failed" sifatida
 * qayd etiladi va action "failed" deb audit qilinadi.
 */
async function handleSendSmsAction(config: z.infer<typeof sendSmsActionSchema>, { ctx, deal, rule }: AutomationContext) {
  const { maskPhone, sendAutomationSms } = await import("./sms")
  const templateDeal = deal.templateVars ? deal : { ...deal, templateVars: await loadDealTemplateVars(deal) }
  const configuredPhone = config.phone?.trim() ? renderAutomationTemplate(config.phone, templateDeal) : ""
  const rawPhone = configuredPhone || templateDeal.templateVars?.contact?.phone || null
  const body = renderAutomationTemplate(config.body, templateDeal)

  const result = await sendAutomationSms({
    workspaceId: ctx.workspaceId,
    to: rawPhone,
    body,
    requestId: `automation-sms-${rule.id}-${deal.id}-${Date.now()}`,
  })

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_TYPES.deal,
    entityId: deal.id,
    type: result.success ? "automation.sms_sent" : "automation.sms_failed",
    payload: {
      phone: maskPhone(result.to),
      via: "automation",
      ...(result.success
        ? { messageId: result.messageId }
        : { reason: toTimelineReason(result.error, "sms_send_failed") }),
    },
  })

  if (!result.success) {
    logger.warn({ dealId: deal.id, reason: result.error }, "[automation] SMS send failed")
    throw new ReportedActionError(result.error)
  }
}

// Bir xil xabar bir daqiqa ichida takrorlanmasin, lekin keyinroq (masalan, bitim qayta kirganda)
// yana yuborilishi mumkin bo'lsin — dedupeKey vaqt oralig'ini (bucket) ham o'z ichiga oladi (S27).
const NOTIFICATION_DEDUPE_BUCKET_MS = 60_000

async function handleSendNotificationAction(
  config: z.infer<typeof sendNotificationActionSchema>,
  { ctx, deal, rule }: AutomationContext,
  actionId: string
): Promise<ActionSkipReason | undefined> {
  const legacyRecipient = config.recipientId
    ? await prisma.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId: ctx.workspaceId, userId: config.recipientId } },
        select: { userId: true },
      })
    : null
  const recipientIds = config.recipientId
    ? legacyRecipient
      ? [legacyRecipient.userId]
      : []
    : (await resolveAutomationRecipients(ctx.workspaceId, deal, config)).map((recipient) => recipient.userId)
  if (recipientIds.length === 0) {
    logger.warn({ dealId: deal.id }, "[automation] no recipient for notification")
    return "no_recipients"
  }

  logger.info({ recipientIds, dealId: deal.id }, "[automation] Sending notification")

  const title = renderAutomationTemplate(config.title, deal)
  const message = renderAutomationTemplate(config.message, deal)
  const link = `/deals?id=${deal.id}`
  const bucket = Math.floor(Date.now() / NOTIFICATION_DEDUPE_BUCKET_MS)
  await createNotifications(
    recipientIds.map((recipientId) => ({
      workspaceId: ctx.workspaceId,
      userId: recipientId,
      title,
      body: message,
      type: "AUTOMATION",
      link,
      dedupeKey: `automation:${rule.id}:${actionId}:${deal.id}:${recipientId}:${bucket}`,
    }))
  )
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

async function handleCreateFeedPostAction(
  config: z.infer<typeof createFeedPostActionSchema>,
  { ctx, deal }: AutomationContext
) {
  const title = renderAutomationTemplate(config.title, deal)
  const body = renderAutomationTemplate(config.body, deal)
  const result = await createAutomationFeedPost({
    workspaceId: ctx.workspaceId,
    deal,
    config,
    title,
    body,
    authorUserId: deal.ownerId,
  })

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_TYPES.deal,
    entityId: deal.id,
    type: "automation.feed_post_created",
    payload: {
      postId: result.postId,
      recipientUserIds: result.recipientUserIds,
      importance: config.importance,
      via: "automation",
    },
  })
}

async function handleCreateInternalChatAction(
  config: z.infer<typeof createInternalChatActionSchema>,
  { ctx, deal }: AutomationContext
) {
  const result = await createAutomationInternalChat({
    workspaceId: ctx.workspaceId,
    deal,
    config,
    title: renderAutomationTemplate(config.title, deal),
    initialMessage: config.initialMessage ? renderAutomationTemplate(config.initialMessage, deal) : null,
    createdByUserId: deal.ownerId,
  })

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_TYPES.deal,
    entityId: deal.id,
    type: "automation.internal_chat_created",
    payload: {
      chatId: result.chatId,
      messageId: result.messageId ?? null,
      recipientUserIds: result.recipientUserIds,
      importance: config.importance,
      via: "automation",
    },
  })
}

async function handleAddInternalChatMembersAction(
  config: z.infer<typeof addInternalChatMembersActionSchema>,
  { ctx, deal }: AutomationContext
) {
  const result = await addAutomationInternalChatMembers({
    workspaceId: ctx.workspaceId,
    deal,
    config,
  })

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_TYPES.deal,
    entityId: deal.id,
    type: "automation.internal_chat_members_added",
    payload: {
      chatId: result.chatId,
      recipientUserIds: result.recipientUserIds,
      via: "automation",
    },
  })
}

async function handleSendInternalChatMessageAction(
  config: z.infer<typeof sendInternalChatMessageActionSchema>,
  { ctx, deal }: AutomationContext
) {
  const result = await sendAutomationInternalChatMessage({
    workspaceId: ctx.workspaceId,
    deal,
    config,
    body: renderAutomationTemplate(config.body, deal),
  })

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_TYPES.deal,
    entityId: deal.id,
    type: "automation.internal_chat_message_sent",
    payload: {
      chatId: result.chatId,
      messageId: result.messageId ?? null,
      recipientUserIds: result.recipientUserIds,
      via: "automation",
    },
  })
}

async function handleSendDirectEmployeeMessageAction(
  config: z.infer<typeof sendDirectEmployeeMessageActionSchema>,
  { ctx, deal }: AutomationContext
) {
  const result = await sendDirectEmployeeMessage({
    workspaceId: ctx.workspaceId,
    deal,
    config,
    body: renderAutomationTemplate(config.body, deal),
  })

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_TYPES.deal,
    entityId: deal.id,
    type: "automation.direct_employee_message_sent",
    payload: {
      chatId: result.chatId,
      messageId: result.messageId ?? null,
      recipientUserIds: result.recipientUserIds,
      via: "automation",
    },
  })
}

async function handleSendEmployeeEmailAction(
  config: z.infer<typeof sendEmployeeEmailActionSchema>,
  { ctx, deal }: AutomationContext
) {
  const subject = renderAutomationTemplate(config.subject, deal)
  const result = await sendEmployeeEmail({
    workspaceId: ctx.workspaceId,
    deal,
    config,
    subject,
    body: renderAutomationTemplate(config.body, deal),
    html: textToEmailHtml(renderAutomationTemplate(config.body, deal, { escapeHtml: true })),
  })

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_TYPES.deal,
    entityId: deal.id,
    type: "automation.employee_email_sent",
    payload: {
      recipientUserIds: result.recipientUserIds,
      subject,
      via: "automation",
    },
  })
}

async function handleSendEmployeeSmsAction(
  config: z.infer<typeof sendEmployeeSmsActionSchema>,
  { ctx, deal }: AutomationContext
) {
  const result = await sendEmployeeSms({
    workspaceId: ctx.workspaceId,
    deal,
    config,
    body: renderAutomationTemplate(config.body, deal),
  })

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_TYPES.deal,
    entityId: deal.id,
    type: "automation.employee_sms_sent",
    payload: {
      recipientUserIds: result.recipientUserIds,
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

/**
 * Shartnoma qilindi roboti: Application uchun talab qilingan barcha
 * hujjatlar (passport, shartnoma, diplom va depozit to'lovi) yuklanganini
 * tekshiradi va hammasi mavjud bo'lsa targetStage'ga ko'chiradi.
 */
async function handleValidateApplicationDocumentsAction(
  config: z.infer<typeof validateApplicationDocumentsActionSchema>,
  { ctx, deal }: AutomationContext
) {
  // Ta'lim moduliga xos robot (U3): modul o'chiq bo'lsa ishlamaydi.
  const { isWorkspaceModuleEnabled } = await import("../workspace-settings")
  if (!(await isWorkspaceModuleEnabled(ctx.workspaceId, "education"))) {
    throw new Error("education_module_disabled")
  }

  const dealRow = await prisma.deal.findFirst({
    where: { id: deal.id, workspaceId: ctx.workspaceId },
    select: { id: true, contactId: true, leadId: true, ownerId: true },
  })

  if (!dealRow) {
    logger.warn({ dealId: deal.id }, "[automation] validate_documents: deal not found")
    return
  }

  // Deal yoki bog'liq Lead'ga tegishli, talab qilingan templatga mos va
  // qabul qilingan statusdagi hujjatlarni hisoblaymiz.
  const documents = await prisma.crmDocument.findMany({
    where: {
      workspaceId: ctx.workspaceId,
      OR: [{ dealId: deal.id }, ...(dealRow.leadId ? [{ leadId: dealRow.leadId }] : [])],
      ...(config.requiredDocumentTemplateIds.length > 0
        ? { templateId: { in: config.requiredDocumentTemplateIds } }
        : {}),
      status: { in: config.acceptableDocumentStatuses },
    },
    select: { id: true, templateId: true, status: true },
  })

  const documentCount = documents.length
  const presentTemplateIds = new Set(
    documents.map((doc) => doc.templateId).filter((id): id is string => Boolean(id))
  )
  const missingTemplateIds = config.requiredDocumentTemplateIds.filter(
    (id) => !presentTemplateIds.has(id)
  )

  let depositMissing = false
  if (config.requireDepositPayment) {
    const payments = await prisma.crmPayment.findMany({
      where: {
        workspaceId: ctx.workspaceId,
        OR: [{ dealId: deal.id }, ...(dealRow.leadId ? [{ leadId: dealRow.leadId }] : [])],
        status: "paid",
      },
      select: { id: true },
    })
    depositMissing = payments.length === 0
  }

  const isComplete =
    documentCount >= config.minimumDocumentCount &&
    missingTemplateIds.length === 0 &&
    !depositMissing

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_TYPES.deal,
    entityId: deal.id,
    type: isComplete
      ? "automation.documents_validated"
      : "automation.documents_validation_failed",
    payload: {
      documentCount,
      minimumDocumentCount: config.minimumDocumentCount,
      missingTemplateIds,
      depositMissing,
      via: "automation",
    },
  })

  if (!isComplete) {
    if (config.notifyResponsibleOnMissing && dealRow.ownerId) {
      const reasonBits: string[] = []
      if (documentCount < config.minimumDocumentCount) {
        reasonBits.push(
          `Hujjatlar yetarli emas (${documentCount}/${config.minimumDocumentCount})`
        )
      }
      if (missingTemplateIds.length > 0) {
        reasonBits.push(`Yetishmayotgan shabloni: ${missingTemplateIds.length} ta`)
      }
      if (depositMissing) reasonBits.push("Depozit to'lovi qabul qilinmagan")

      await createNotifications([
        {
          workspaceId: ctx.workspaceId,
          userId: dealRow.ownerId,
          title: "Hujjatlar to'liq emas",
          body: reasonBits.join(". "),
          type: AUTOMATION_NOTIFICATION_TYPE,
          link: `/deals?id=${deal.id}`,
          dedupeKey: `validate_docs:${deal.id}:${Date.now()}`,
        },
      ]).catch(() => undefined)
    }
    return
  }

  // Barcha hujjatlar mavjud — keyingi stage'ga ko'chiramiz.
  // targetStageId shu workspace'dagi mavjud bosqich bo'lishi shart; bitim pipelineId ham
  // bosqichning voronkasiga moslab yangilanadi (S25).
  if (config.targetStageId && config.targetStageId !== deal.stageId) {
    const targetStage = await prisma.stage.findFirst({
      where: { id: config.targetStageId, workspaceId: ctx.workspaceId, deletedAt: null, pipeline: { deletedAt: null } },
      select: { id: true },
    })
    if (!targetStage) {
      throw new Error("target_stage_not_found")
    }
    const move = await moveDealToStage({
      workspaceId: ctx.workspaceId,
      dealId: deal.id,
      stageId: targetStage.id,
    })
    if (move) {
      const payload = { ...move, via: "validate_application_documents" }
      await recordTimelineEvent({
        workspaceId: ctx.workspaceId,
        entityType: TIMELINE_ENTITY_TYPES.deal,
        entityId: deal.id,
        type: "deal.stage_changed",
        payload,
      })
      await emitEvent({
        name: "deal.stage_changed",
        workspaceId: ctx.workspaceId,
        entityType: TIMELINE_ENTITY_TYPES.deal,
        entityId: deal.id,
        payload,
      })
    }
  }

  // Application Status'ni yangilash
  if (config.createApplicationStatus) {
    const application = await prisma.application.findFirst({
      where: {
        workspaceId: ctx.workspaceId,
        OR: [{ dealId: deal.id }, ...(dealRow.contactId ? [{ contactId: dealRow.contactId }] : [])],
      },
      select: { id: true, status: true, submittedAt: true, acceptedAt: true, rejectedAt: true },
      orderBy: { createdAt: "desc" },
    })
    if (application) {
      const nextStatus = config.createApplicationStatus
      const now = new Date()
      const updated = await prisma.application.update({
        where: { id: application.id },
        data: {
          status: nextStatus as never,
          ...(application.status === nextStatus ? {} : { statusChangedAt: now }),
          ...getApplicationStatusDates(application, nextStatus as ApplicationStatus, now),
        },
      }).catch(() => undefined)
      if (updated) {
        await emitStatusChanged({
          workspaceId: ctx.workspaceId,
          entity: "application",
          entityId: application.id,
          fromStatus: application.status,
          toStatus: nextStatus,
          actorUserId: null,
          extra: { via: "validate_application_documents" },
        })
      }
    }
  }
}

/**
 * Mas'ul xodimga Telegram bot orqali xabar yuboradi.
 * Bot tokeni .env'da TELEGRAM_NOTIFY_BOT_TOKEN sifatida saqlanishi kerak.
 * Telegram orqali yetib bormagan xodimga (fallback yoqilgan bo'lsa) tizim ichida bildirishnoma boradi.
 */
async function handleSendTelegramToEmployeeAction(
  config: z.infer<typeof sendTelegramToEmployeeActionSchema>,
  { ctx, deal }: AutomationContext
): Promise<ActionSkipReason | undefined> {
  const { resolveAutomationRecipients } = await import("./employee-alerts")
  const recipients = await resolveAutomationRecipients(ctx.workspaceId, deal, config)

  if (recipients.length === 0) {
    logger.warn(
      { workspaceId: ctx.workspaceId, dealId: deal.id, recipientType: config.recipientType },
      "[automation] send_telegram_to_employee: no recipients"
    )
    return "no_recipients"
  }

  const botToken = process.env.TELEGRAM_NOTIFY_BOT_TOKEN
  const title = config.title ? renderAutomationTemplate(config.title, deal) : ""
  const message = renderAutomationTemplate(config.message, deal)
  const text = title ? `${title}\n\n${message}` : message

  // User.telegramChatId orqali topish
  const users = await prisma.user.findMany({
    where: { id: { in: recipients.map((r) => r.userId) } },
    select: { id: true, telegramChatId: true },
  })
  const deliveredUserIds = new Set<string>()

  for (const user of users) {
    const chatId = user.telegramChatId
    if (botToken && chatId) {
      try {
        const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          // Oddiy matn: Markdown'da mijoz ismidagi "_" yoki "*" xabarni butunlay rad ettiradi.
          body: JSON.stringify({ chat_id: chatId, text }),
          signal: AbortSignal.timeout(10_000),
        })
        if (res.ok) {
          deliveredUserIds.add(user.id)
        } else {
          logger.warn(
            { status: res.status, userId: user.id },
            "[automation] telegram send failed"
          )
        }
      } catch (err) {
        logger.error({ err, userId: user.id }, "[automation] telegram fetch error")
      }
    }
  }

  const undelivered = users.filter((user) => !deliveredUserIds.has(user.id))
  if (config.fallbackInAppNotification && undelivered.length > 0) {
    await createNotifications(
      undelivered.map((user) => ({
        workspaceId: ctx.workspaceId,
        userId: user.id,
        title: title || "Yangi xabar",
        body: message,
        type: AUTOMATION_NOTIFICATION_TYPE,
        link: `/deals?id=${deal.id}`,
        dedupeKey: `tg_notify:${deal.id}:${user.id}:${Date.now()}`,
      }))
    )
  } else if (deliveredUserIds.size === 0) {
    throw new Error("telegram_not_delivered")
  }

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_TYPES.deal,
    entityId: deal.id,
    type: deliveredUserIds.size > 0 ? "automation.telegram_sent" : "automation.telegram_fallback_sent",
    payload: {
      recipientCount: deliveredUserIds.size || undelivered.length,
      via: "automation",
    },
  })
}
