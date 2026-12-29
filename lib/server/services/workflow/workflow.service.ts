import { createQueue } from "@/lib/server/queue"
import type { AppEvent } from "@/lib/server/events"
import { AUTOMATION_MAX_DEPTH, emitEvent, getAutomationDepth } from "@/lib/server/events"
import { sendEmail } from "@/lib/server/email"
import { logger } from "@/lib/server/logger"
import { enqueueWebhookDelivery } from "@/lib/server/webhooks"
import { isWorkspaceModuleEnabled } from "@/lib/server/workspace-settings"
import { orgStructureService } from "@/lib/server/services/org-structure"
import type { JsonObject, JsonValue } from "@/lib/shared/json"
import { WORKSPACE_MODULES } from "@/lib/shared/workspace-modules"
import { WorkflowNodeSkippedError, WorkflowServiceError } from "./workflow.errors"
import * as repository from "./workflow.repository"
import type {
  WorkflowActor,
  WorkflowCreateInput,
  WorkflowExecutionDetails,
  WorkflowExecutionRecord,
  WorkflowNodeInput,
  WorkflowNodeType,
  WorkflowRecord,
  WorkflowResumeJob,
  WorkflowRuntimeContext,
  WorkflowTriggerType,
  WorkflowUpdateInput,
  WorkflowEntitySnapshot,
} from "./workflow.types"
import { WORKFLOW_EXECUTION_QUEUE } from "./workflow.types"
import {
  collectWorkflowNodeReferences,
  isEducationTriggerType,
  validateNoNewUnsupportedNodes,
  validateWorkflowNodes,
} from "./workflow.validation"

const workflowExecutionQueue = createQueue<WorkflowResumeJob>(WORKFLOW_EXECUTION_QUEUE)

/**
 * Bu node turlarida "skip" (o'tkazib yuborish) xavfli: approval/forma o'tkazib yuborilsa
 * workflow tasdiqsiz davom etadi. Shuning uchun ular uchun skip xatosi execution'ni to'xtatadi.
 */
const NON_SKIPPABLE_NODE_TYPES: ReadonlySet<WorkflowNodeType> = new Set<WorkflowNodeType>(["approval", "request_form"])

const DECISION_ALREADY_RESOLVED_MESSAGE = "Bu so'rov allaqachon hal qilingan"

function getEntryNode(workflow: WorkflowRecord): WorkflowNodeInput | null {
  if (workflow.nodes.length === 0) {
    return null
  }

  const incoming = new Set<string>()
  for (const node of workflow.nodes) {
    for (const nextNodeId of node.nextNodes) {
      incoming.add(nextNodeId)
    }
  }

  return workflow.nodes.find((node) => !incoming.has(node.id)) ?? workflow.nodes[0]
}

function getNodeMap(workflow: WorkflowRecord): Map<string, WorkflowNodeInput> {
  return new Map(workflow.nodes.map((node) => [node.id, node]))
}

function resolveJsonPath(source: JsonValue, path: string): JsonValue | null {
  const segments = path.split(".").filter(Boolean)
  let current: JsonValue | null = source

  for (const segment of segments) {
    if (!current || typeof current !== "object" || Array.isArray(current)) {
      return null
    }
    current = current[segment] ?? null
  }

  return current
}

function getConditionValue(
  snapshot: WorkflowEntitySnapshot,
  runtimeContext: WorkflowRuntimeContext,
  extras: { formSubmission?: JsonObject },
  field: string
): JsonValue | null {
  if (field.startsWith("payload.")) {
    return resolveJsonPath((runtimeContext.event.payload ?? {}) as JsonValue, field.replace("payload.", ""))
  }
  if (field.startsWith("form.")) {
    return resolveJsonPath((extras.formSubmission ?? {}) as JsonValue, field.replace("form.", ""))
  }
  return resolveJsonPath(snapshot.values, field) ?? snapshot.values[field] ?? null
}

function evaluateCondition(
  snapshot: WorkflowEntitySnapshot,
  runtimeContext: WorkflowRuntimeContext,
  extras: { formSubmission?: JsonObject },
  node: WorkflowNodeInput
): boolean {
  const field = typeof node.config.field === "string" ? node.config.field : ""
  const operator = typeof node.config.operator === "string" ? node.config.operator : "equals"
  const expected = "value" in node.config ? node.config.value : null
  const actual = getConditionValue(snapshot, runtimeContext, extras, field)

  switch (operator) {
    case "not_equals":
      return actual !== expected
    case "contains":
      return typeof actual === "string" && typeof expected === "string"
        ? actual.includes(expected)
        : Array.isArray(actual)
          ? actual.includes(expected)
          : false
    case "gt":
      return typeof actual === "number" && typeof expected === "number" ? actual > expected : false
    case "lt":
      return typeof actual === "number" && typeof expected === "number" ? actual < expected : false
    case "exists":
      return actual !== null
    case "equals":
    default:
      return actual === expected
  }
}

function mapEventToTrigger(event: AppEvent): { triggerType: string; entityType: string } | null {
  switch (event.name) {
    case "deal.created":
      return { triggerType: "deal_created", entityType: "deal" }
    case "deal.stage_changed":
      return { triggerType: "deal_stage_changed", entityType: "deal" }
    case "lead.created":
      return { triggerType: "lead_created", entityType: "lead" }
    case "application.status_changed":
      return { triggerType: "application_status_changed", entityType: "application" }
    case "visa.status_changed":
      return { triggerType: "visa_status_changed", entityType: "visa_application" }
    case "deadline.approaching":
      return { triggerType: "deadline_approaching", entityType: "deadline" }
    default:
      return null
  }
}

function matchesWorkflowTrigger(workflow: WorkflowRecord, snapshot: WorkflowEntitySnapshot, event: AppEvent): boolean {
  const config = workflow.trigger.config ?? {}

  if (workflow.trigger.type === "deal_created") {
    const pipelineId = typeof config.pipelineId === "string" ? config.pipelineId : null
    const stageId = typeof config.stageId === "string" ? config.stageId : null
    const entityPipelineId = typeof snapshot.values.pipelineId === "string" ? snapshot.values.pipelineId : null
    const entityStageId = typeof snapshot.values.stageId === "string" ? snapshot.values.stageId : null
    return (!pipelineId || pipelineId === entityPipelineId) && (!stageId || stageId === entityStageId)
  }

  if (workflow.trigger.type === "deal_stage_changed") {
    const toStageId = typeof config.stageId === "string" ? config.stageId : null
    const eventToStageId = typeof event.payload?.toStageId === "string" ? event.payload.toStageId : null
    return !toStageId || toStageId === eventToStageId || toStageId === snapshot.values.stageId
  }

  if (workflow.trigger.type === "application_status_changed" || workflow.trigger.type === "visa_status_changed") {
    const status = typeof config.status === "string" ? config.status : null
    return !status || status === snapshot.values.status
  }

  if (workflow.trigger.type === "deadline_approaching") {
    const deadlineType = typeof config.deadlineType === "string" ? config.deadlineType : null
    return !deadlineType || deadlineType === snapshot.values.type
  }

  return true
}

interface ResolvedWorkflowTarget {
  userId: string | null
  orgUnitId: string | null
}

function getTrimmedConfigString(config: JsonObject, key: string): string | null {
  const value = config[key]
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null
}

async function resolveTarget(
  workspaceId: string,
  snapshot: WorkflowEntitySnapshot,
  config: JsonObject
): Promise<ResolvedWorkflowTarget> {
  const explicitOrgUnitId = getTrimmedConfigString(config, "orgUnitId")
  const explicitUserId = getTrimmedConfigString(config, "userId")
  if (explicitUserId) {
    // Saqlangandan keyin xodim workspace'dan chiqarilgan bo'lishi mumkin — begona userga
    // vazifa/approval/egalik berilmasligi uchun runtime'da qayta tekshiramiz.
    if (!(await repository.isWorkspaceMember(workspaceId, explicitUserId))) {
      throw new WorkflowNodeSkippedError("Ko'rsatilgan xodim bu workspace a'zosi emas")
    }
    return { userId: explicitUserId, orgUnitId: explicitOrgUnitId }
  }

  const targetType = typeof config.targetType === "string" ? config.targetType : "owner"
  if (targetType === "owner") {
    return { userId: snapshot.ownerId, orgUnitId: explicitOrgUnitId }
  }

  if (targetType === "org_manager") {
    const orgUnitId =
      explicitOrgUnitId ??
      snapshot.orgUnitId ??
      (await orgStructureService.resolveMembershipOrgUnitId(
        workspaceId,
        snapshot.branchId,
        snapshot.departmentId
      ))

    return {
      userId: await orgStructureService.resolveManagerUserId(workspaceId, orgUnitId),
      orgUnitId,
    }
  }

  return { userId: null, orgUnitId: explicitOrgUnitId }
}

async function resolveTargetUserId(
  workspaceId: string,
  snapshot: WorkflowEntitySnapshot,
  config: JsonObject
): Promise<string | null> {
  return (await resolveTarget(workspaceId, snapshot, config)).userId
}

/**
 * Approval / form so'rovini kim hal qila oladi:
 *  - workspace root admin;
 *  - so'rov biriktirilgan foydalanuvchi (targetUserId);
 *  - so'rov biriktirilgan org unit'ning hozirgi rahbari (ierarxiya bo'yicha yuqoriga qarab).
 */
async function canActorDecide(
  workspaceId: string,
  target: { targetUserId: string | null; targetOrgUnitId: string | null },
  actor: WorkflowActor
): Promise<boolean> {
  if (actor.isWorkspaceAdmin) {
    return true
  }
  if (target.targetUserId && target.targetUserId === actor.userId) {
    return true
  }
  if (target.targetOrgUnitId) {
    const managerUserId = await orgStructureService.resolveManagerUserId(workspaceId, target.targetOrgUnitId)
    if (managerUserId && managerUserId === actor.userId) {
      return true
    }
  }
  return false
}

async function assertTriggerAllowed(workspaceId: string, triggerType: WorkflowTriggerType): Promise<void> {
  if (!isEducationTriggerType(triggerType)) {
    return
  }
  if (!(await isWorkspaceModuleEnabled(workspaceId, "education"))) {
    throw new WorkflowServiceError(
      400,
      `Bu trigger faqat "${WORKSPACE_MODULES.education.label}" moduli yoqilgan workspace'da ishlaydi. Sozlamalar → Modullar bo'limidan yoqing.`
    )
  }
}

async function assertNodeReferencesInWorkspace(workspaceId: string, nodes: WorkflowNodeInput[]): Promise<void> {
  const references = collectWorkflowNodeReferences(nodes)
  if (references.userIds.size === 0 && references.orgUnitIds.size === 0) {
    return
  }

  const [memberUserIds, workspaceOrgUnitIds] = await Promise.all([
    repository.findWorkspaceMemberUserIds(workspaceId, [...references.userIds.keys()]),
    repository.findWorkspaceOrgUnitIds(workspaceId, [...references.orgUnitIds.keys()]),
  ])

  for (const [userId, nodeId] of references.userIds) {
    if (!memberUserIds.has(userId)) {
      throw new WorkflowServiceError(400, `"${nodeId}" qadamida ko'rsatilgan xodim bu workspace a'zosi emas`)
    }
  }
  for (const [orgUnitId, nodeId] of references.orgUnitIds) {
    if (!workspaceOrgUnitIds.has(orgUnitId)) {
      throw new WorkflowServiceError(400, `"${nodeId}" qadamida ko'rsatilgan bo'lim bu workspace'ga tegishli emas`)
    }
  }
}

async function resolveEmailRecipient(
  snapshot: WorkflowEntitySnapshot,
  config: JsonObject
): Promise<string | null> {
  const explicitEmail = typeof config.to === "string" ? config.to.trim() : ""
  if (explicitEmail) {
    return explicitEmail
  }

  const entityEmail = snapshot.values.email
  if (typeof entityEmail === "string" && entityEmail.trim().length > 0) {
    return entityEmail
  }

  if (!snapshot.ownerId) {
    return null
  }

  return repository.getUserEmail(snapshot.ownerId)
}

async function finalizeExecution(
  executionId: string,
  error?: string
): Promise<void> {
  await repository.updateExecution(executionId, {
    status: error ? "failed" : "completed",
    waitingFor: null,
    waitUntil: null,
    currentNodeId: null,
    completedAt: new Date(),
    error: error ?? null,
  })
}

async function continueFromNode(
  workflow: WorkflowRecord,
  execution: WorkflowExecutionRecord,
  runtimeContext: WorkflowRuntimeContext,
  startNodeId: string,
  extras: { formSubmission?: JsonObject } = {}
): Promise<void> {
  const nodeMap = getNodeMap(workflow)
  let cursor: string | null = startNodeId
  let snapshot = runtimeContext.snapshot

  while (cursor) {
    const node = nodeMap.get(cursor)
    if (!node) {
      await finalizeExecution(execution.id, "Workflow node topilmadi")
      return
    }

    await repository.updateExecution(execution.id, {
      status: "running",
      waitingFor: null,
      waitUntil: null,
      currentNodeId: node.id,
      completedAt: null,
      error: null,
    })

    try {
      if (node.type === "condition") {
        const result = evaluateCondition(snapshot, runtimeContext, extras, node)
        await repository.createExecutionStep({
          workspaceId: execution.workspaceId,
          workflowId: workflow.id,
          executionId: execution.id,
          nodeId: node.id,
          nodeType: node.type,
          status: "completed",
          input: { config: node.config, snapshot: snapshot.values },
          output: { result },
          completedAt: new Date(),
        })
        cursor = result ? (node.nextNodes[0] ?? null) : (node.nextNodes[1] ?? null)
        continue
      }

      if (node.type === "wait") {
        const minutes = typeof node.config.minutes === "number" ? node.config.minutes : 0
        const step = await repository.createExecutionStep({
          workspaceId: execution.workspaceId,
          workflowId: workflow.id,
          executionId: execution.id,
          nodeId: node.id,
          nodeType: node.type,
          status: "waiting",
          input: { minutes },
        })
        const waitUntil = new Date(Date.now() + minutes * 60_000)
        await repository.updateExecution(execution.id, {
          status: "waiting",
          waitingFor: "wait",
          waitUntil,
          currentNodeId: node.id,
        })
        await workflowExecutionQueue.add(`workflow:wait:${execution.id}:${step.id}`, {
          workspaceId: execution.workspaceId,
          executionId: execution.id,
          stepId: step.id,
          reason: "wait",
        }, {
          delay: minutes * 60_000,
          maxAttempts: 3,
        })
        return
      }

      if (node.type === "approval") {
        const target = await resolveTarget(execution.workspaceId, snapshot, node.config)
        const step = await repository.createExecutionStep({
          workspaceId: execution.workspaceId,
          workflowId: workflow.id,
          executionId: execution.id,
          nodeId: node.id,
          nodeType: node.type,
          status: "waiting",
          input: node.config,
        })
        await repository.createApproval({
          workspaceId: execution.workspaceId,
          executionId: execution.id,
          stepId: step.id,
          targetType: typeof node.config.targetType === "string" ? node.config.targetType : "owner",
          targetUserId: target.userId,
          targetOrgUnitId: target.orgUnitId,
          title: typeof node.config.title === "string" ? node.config.title : "Tasdiq talab qilinadi",
          description: typeof node.config.description === "string" ? node.config.description : null,
        })
        await repository.updateExecution(execution.id, {
          status: "waiting",
          waitingFor: "approval",
          currentNodeId: node.id,
        })
        return
      }

      if (node.type === "request_form") {
        const target = await resolveTarget(execution.workspaceId, snapshot, node.config)
        const step = await repository.createExecutionStep({
          workspaceId: execution.workspaceId,
          workflowId: workflow.id,
          executionId: execution.id,
          nodeId: node.id,
          nodeType: node.type,
          status: "waiting",
          input: node.config,
        })
        await repository.createFormRequest({
          workspaceId: execution.workspaceId,
          executionId: execution.id,
          stepId: step.id,
          targetType: typeof node.config.targetType === "string" ? node.config.targetType : "owner",
          targetUserId: target.userId,
          targetOrgUnitId: target.orgUnitId,
          title: typeof node.config.title === "string" ? node.config.title : "Forma talab qilinadi",
          description: typeof node.config.description === "string" ? node.config.description : null,
          formSchema: node.config.formSchema ?? {},
        })
        await repository.updateExecution(execution.id, {
          status: "waiting",
          waitingFor: "form_request",
          currentNodeId: node.id,
        })
        return
      }

      if (node.type === "send_email") {
        const to = await resolveEmailRecipient(snapshot, node.config)
        if (!to) {
          throw new Error("Workflow email recipient aniqlanmadi")
        }
        await sendEmail({
          to,
          subject: typeof node.config.subject === "string" ? node.config.subject : "Workflow xabari",
          html: typeof node.config.message === "string" ? node.config.message : "",
        })
      }

      if (node.type === "send_notification") {
        const targetUserId = await resolveTargetUserId(execution.workspaceId, snapshot, node.config)
        if (!targetUserId) {
          throw new Error("Workflow notification recipient aniqlanmadi")
        }
        await repository.createWorkflowNotification({
          workspaceId: execution.workspaceId,
          userId: targetUserId,
          title: typeof node.config.title === "string" ? node.config.title : "Workflow xabari",
          body: typeof node.config.message === "string" ? node.config.message : "",
          dedupeKey: `${execution.id}:${node.id}`,
        })
      }

      if (node.type === "send_telegram") {
        // Legacy node: avval hech kim tinglamaydigan "workflow.telegram.requested" eventini
        // chiqarardi (amalda no-op). Endi yangi qo'shish taqiqlangan; mavjudlari o'tkaziladi.
        throw new WorkflowNodeSkippedError("Telegram xabar qadami qo'llab-quvvatlanmaydi — qadam o'tkazib yuborildi")
      }

      if (node.type === "assign_user") {
        const targetUserId = await resolveTargetUserId(execution.workspaceId, snapshot, node.config)
        if (!targetUserId) {
          throw new Error("Assign user uchun target topilmadi")
        }
        await repository.updateEntityOwner(snapshot, targetUserId)
        snapshot = {
          ...snapshot,
          ownerId: targetUserId,
        }
      }

      if (node.type === "update_status") {
        const status = typeof node.config.status === "string" ? node.config.status : ""
        const previousStatus = typeof snapshot.values.status === "string" ? snapshot.values.status : null
        await repository.updateEntityStatus(snapshot, status)
        // Lid statusi o'zgarishi lid robotlari/webhook'lariga ham yetib borishi uchun
        // "lead.status_changed" chiqaramiz (zanjir chuqurligi +1 — rekursiya himoyasi).
        if (snapshot.type === "lead" && status && previousStatus !== status) {
          await emitEvent({
            name: "lead.status_changed",
            workspaceId: execution.workspaceId,
            entityType: "lead",
            entityId: snapshot.id,
            payload: {
              workspaceId: execution.workspaceId,
              leadId: snapshot.id,
              fromStatus: previousStatus,
              toStatus: status,
              actorUserId: null,
              via: "workflow",
              workflowId: workflow.id,
              automationDepth: getAutomationDepth(runtimeContext.event) + 1,
              originRuleId: `workflow:${workflow.id}`,
            },
          })
        }
        snapshot = {
          ...snapshot,
          values: {
            ...snapshot.values,
            status,
          },
        }
      }

      if (node.type === "create_task") {
        const targetUserId = await resolveTargetUserId(execution.workspaceId, snapshot, node.config)
        if (!targetUserId) {
          throw new Error("Task owner aniqlanmadi")
        }
        const dueMinutes = typeof node.config.dueInMinutes === "number" ? node.config.dueInMinutes : 0
        await repository.createTaskForEntity({
          workspaceId: execution.workspaceId,
          ownerId: targetUserId,
          entityType: snapshot.type,
          entityId: snapshot.id,
          title: typeof node.config.title === "string" ? node.config.title : "Workflow task",
          description: typeof node.config.description === "string" ? node.config.description : null,
          dueAt: dueMinutes > 0 ? new Date(Date.now() + dueMinutes * 60_000) : null,
        })
      }

      if (node.type === "set_field") {
        const field = typeof node.config.field === "string" ? node.config.field : ""
        const value = node.config.value ?? null
        await repository.setEntityField(snapshot, field, value)
        snapshot = {
          ...snapshot,
          values: {
            ...snapshot.values,
            [field]: value,
          },
        }
      }

      if (node.type === "webhook") {
        const url = typeof node.config.url === "string" ? node.config.url : ""
        await enqueueWebhookDelivery({
          // Secret Redis job'iga ko'chirilmaydi — yetkazish vaqtida WorkflowNode.config'dan o'qiladi (S12).
          subscriptionId: `workflow:${workflow.id}:${node.id}`,
          url,
          event: {
            name: "workflow.webhook",
            workspaceId: execution.workspaceId,
            entityId: snapshot.id,
            payload: {
              workflowId: workflow.id,
              executionId: execution.id,
              entityType: snapshot.type,
              snapshot: snapshot.values,
            },
            timestamp: new Date().toISOString(),
          },
          attempt: 1,
          maxAttempts: 3,
        }, `workflow:${execution.id}:${node.id}`)
      }

      await repository.createExecutionStep({
        workspaceId: execution.workspaceId,
        workflowId: workflow.id,
        executionId: execution.id,
        nodeId: node.id,
        nodeType: node.type,
        status: "completed",
        input: node.config,
        output: { nextNodeId: node.nextNodes[0] ?? null },
        completedAt: new Date(),
      })
      cursor = node.nextNodes[0] ?? null
    } catch (error) {
      const message = error instanceof Error ? error.message : "Workflow execution failed"
      if (error instanceof WorkflowNodeSkippedError && !NON_SKIPPABLE_NODE_TYPES.has(node.type)) {
        logger.warn(
          {
            workspaceId: execution.workspaceId,
            workflowId: workflow.id,
            executionId: execution.id,
            nodeId: node.id,
            nodeType: node.type,
            reason: message,
          },
          "[workflow] node skipped"
        )
        await repository.createExecutionStep({
          workspaceId: execution.workspaceId,
          workflowId: workflow.id,
          executionId: execution.id,
          nodeId: node.id,
          nodeType: node.type,
          status: "skipped",
          input: node.config,
          output: { skipped: true, nextNodeId: node.nextNodes[0] ?? null },
          error: message,
          completedAt: new Date(),
        })
        cursor = node.nextNodes[0] ?? null
        continue
      }
      await repository.createExecutionStep({
        workspaceId: execution.workspaceId,
        workflowId: workflow.id,
        executionId: execution.id,
        nodeId: node.id,
        nodeType: node.type,
        status: "failed",
        input: node.config,
        error: message,
        completedAt: new Date(),
      })
      await finalizeExecution(execution.id, message)
      return
    }
  }

  await finalizeExecution(execution.id)
}

export class WorkflowService {
  async list(workspaceId: string): Promise<WorkflowRecord[]> {
    return repository.listWorkflows(workspaceId)
  }

  async getById(workspaceId: string, workflowId: string): Promise<WorkflowRecord | null> {
    return repository.findWorkflowById(workspaceId, workflowId)
  }

  async create(input: WorkflowCreateInput): Promise<WorkflowRecord> {
    const nodes = input.nodes ?? []
    const error = validateWorkflowNodes(nodes, input.isActive ?? true) ?? validateNoNewUnsupportedNodes(nodes)
    if (error) {
      throw new WorkflowServiceError(400, error)
    }
    await assertTriggerAllowed(input.workspaceId, input.trigger.type)
    await assertNodeReferencesInWorkspace(input.workspaceId, nodes)
    return repository.createWorkflow(input)
  }

  async update(workspaceId: string, workflowId: string, input: WorkflowUpdateInput): Promise<WorkflowRecord | null> {
    const existing = await repository.findWorkflowById(workspaceId, workflowId)
    if (!existing) {
      return null
    }

    const nodes = input.nodes ?? existing.nodes
    const isActive = input.isActive ?? existing.isActive
    const error =
      validateWorkflowNodes(nodes, isActive) ??
      (input.nodes !== undefined ? validateNoNewUnsupportedNodes(input.nodes, existing.nodes) : null)
    if (error) {
      throw new WorkflowServiceError(400, error)
    }
    // Trigger o'zgarmagan bo'lsa (eski workflow'ni tahrirlash) bloklamaymiz — runtime'da
    // modul o'chiq bo'lsa ta'lim trigger'lari baribir ishga tushmaydi (handleEvent).
    if (input.trigger !== undefined && input.trigger.type !== existing.trigger.type) {
      await assertTriggerAllowed(workspaceId, input.trigger.type)
    }
    if (input.nodes !== undefined) {
      await assertNodeReferencesInWorkspace(workspaceId, input.nodes)
    }

    return repository.updateWorkflow(workspaceId, workflowId, input)
  }

  async delete(workspaceId: string, workflowId: string): Promise<boolean> {
    return repository.deleteWorkflow(workspaceId, workflowId)
  }

  async listExecutions(workspaceId: string, workflowId?: string, status?: string): Promise<WorkflowExecutionRecord[]> {
    return repository.listExecutions({ workspaceId, workflowId, status })
  }

  async getExecution(workspaceId: string, executionId: string): Promise<WorkflowExecutionDetails | null> {
    return repository.findExecutionById(workspaceId, executionId)
  }

  async handleEvent(event: AppEvent): Promise<void> {
    const mapped = mapEventToTrigger(event)
    if (!mapped) {
      return
    }

    // Rekursiya himoyasi: avtomatlashtirish zanjiri chuqur bo'lsa (workflow ↔ automation
    // ping-pong) workflow'larni ishga tushirmaymiz.
    const automationDepth = getAutomationDepth(event)
    if (automationDepth >= AUTOMATION_MAX_DEPTH) {
      logger.warn(
        { workspaceId: event.workspaceId, event: event.name, automationDepth },
        "[workflow] event ignored: automation depth limit reached"
      )
      return
    }

    if (isEducationTriggerType(mapped.triggerType) && !(await isWorkspaceModuleEnabled(event.workspaceId, "education"))) {
      return
    }

    const snapshot = await repository.resolveEntitySnapshot(mapped.entityType, event.workspaceId, event.entityId)
    if (!snapshot) {
      return
    }

    const workflows = await repository.findMatchingWorkflows(event.workspaceId, mapped.triggerType)
    for (const workflow of workflows) {
      if (!matchesWorkflowTrigger(workflow, snapshot, event)) {
        continue
      }

      const entryNode = getEntryNode(workflow)
      if (!entryNode) {
        continue
      }

      const execution = await repository.createExecution({
        workspaceId: event.workspaceId,
        workflowId: workflow.id,
        entityType: snapshot.type,
        entityId: snapshot.id,
        triggeredBy: {
          eventName: event.name,
          payload: (event.payload ?? {}) as JsonObject,
        },
      })

      await continueFromNode(workflow, execution, { event, snapshot }, entryNode.id)
    }
  }

  async processResumeJob(job: WorkflowResumeJob): Promise<void> {
    const execution = await repository.findExecutionRecord(job.workspaceId, job.executionId)
    if (!execution || execution.waitingFor !== "wait" || !execution.currentNodeId) {
      return
    }

    const workflow = await repository.findWorkflowById(job.workspaceId, execution.workflowId)
    if (!workflow) {
      return
    }

    const node = getNodeMap(workflow).get(execution.currentNodeId)
    if (!node) {
      await finalizeExecution(execution.id, "Pause node topilmadi")
      return
    }

    const snapshot = await repository.resolveEntitySnapshot(execution.entityType ?? "", job.workspaceId, execution.entityId ?? "")
    if (!snapshot) {
      await finalizeExecution(execution.id, "Workflow entity topilmadi")
      return
    }

    await repository.updateExecutionStep(job.stepId, {
      status: "completed",
      output: { resumed: true },
      completedAt: new Date(),
    })

    const nextNodeId = node.nextNodes[0] ?? null
    if (!nextNodeId) {
      await finalizeExecution(execution.id)
      return
    }

    await continueFromNode(workflow, execution, {
      event: {
        name: "workflow.wait.resumed",
        workspaceId: job.workspaceId,
        entityType: "deal",
        entityId: snapshot.id,
        payload: {},
      },
      snapshot,
    }, nextNodeId)
  }

  async approve(
    workspaceId: string,
    workflowId: string,
    approvalId: string,
    note: string | null,
    actor: WorkflowActor
  ): Promise<WorkflowExecutionDetails | null> {
    return this.decideApproval(workspaceId, workflowId, approvalId, note, actor, "approved")
  }

  async reject(
    workspaceId: string,
    workflowId: string,
    approvalId: string,
    note: string | null,
    actor: WorkflowActor
  ): Promise<WorkflowExecutionDetails | null> {
    return this.decideApproval(workspaceId, workflowId, approvalId, note, actor, "rejected")
  }

  async submitForm(
    workspaceId: string,
    workflowId: string,
    formRequestId: string,
    submission: JsonObject,
    actor: WorkflowActor
  ): Promise<WorkflowExecutionDetails | null> {
    const formRequest = await repository.findFormRequestForWorkflow(workspaceId, workflowId, formRequestId)
    if (!formRequest) {
      throw new WorkflowServiceError(404, "Form so'rovi topilmadi")
    }
    if (!(await canActorDecide(workspaceId, formRequest, actor))) {
      throw new WorkflowServiceError(403, "Bu formani to'ldirishga ruxsatingiz yo'q")
    }
    if (formRequest.status !== "pending") {
      throw new WorkflowServiceError(409, DECISION_ALREADY_RESOLVED_MESSAGE)
    }

    const submittedAt = new Date()
    // Shartli (pending → submitted) yangilash: takroriy/parallel so'rov execution'ni ikki marta davom ettirmaydi.
    const claimed = await repository.submitFormRequest(workspaceId, formRequest.id, {
      submissionJson: submission,
      submittedAt,
      submittedByUserId: actor.userId,
    })
    if (!claimed) {
      throw new WorkflowServiceError(409, DECISION_ALREADY_RESOLVED_MESSAGE)
    }

    await repository.updateExecutionStep(formRequest.stepId, {
      status: "completed",
      output: submission,
      completedAt: submittedAt,
    })

    return this.resumeAfterDecision({
      workspaceId,
      executionId: formRequest.executionId,
      waitingFor: "form_request",
      branchIndex: 0,
      eventName: "workflow.form.submitted",
      eventPayload: { formRequestId: formRequest.id },
      missingBranchError: null,
      extras: { formSubmission: submission },
    })
  }

  private async decideApproval(
    workspaceId: string,
    workflowId: string,
    approvalId: string,
    note: string | null,
    actor: WorkflowActor,
    decision: "approved" | "rejected"
  ): Promise<WorkflowExecutionDetails | null> {
    const approval = await repository.findApprovalForWorkflow(workspaceId, workflowId, approvalId)
    if (!approval) {
      throw new WorkflowServiceError(404, "Approval topilmadi")
    }
    if (!(await canActorDecide(workspaceId, approval, actor))) {
      throw new WorkflowServiceError(403, "Bu approval bo'yicha qaror qabul qilishga ruxsatingiz yo'q")
    }
    if (approval.status !== "pending") {
      throw new WorkflowServiceError(409, DECISION_ALREADY_RESOLVED_MESSAGE)
    }

    const decidedAt = new Date()
    // Shartli (faqat pending bo'lsa) yangilash: ikki marta bosish yoki parallel so'rovda
    // faqat bittasi o'tadi va execution bir marta davom etadi.
    const claimed = await repository.decideApproval(workspaceId, approval.id, {
      status: decision,
      decisionNote: note,
      decidedAt,
      decidedByUserId: actor.userId,
      decisionPayload: { decision },
    })
    if (!claimed) {
      throw new WorkflowServiceError(409, DECISION_ALREADY_RESOLVED_MESSAGE)
    }

    await repository.updateExecutionStep(approval.stepId, {
      status: decision === "approved" ? "completed" : "failed",
      output: { decision },
      completedAt: decidedAt,
    })

    return this.resumeAfterDecision({
      workspaceId,
      executionId: approval.executionId,
      waitingFor: "approval",
      branchIndex: decision === "approved" ? 0 : 1,
      eventName: decision === "approved" ? "workflow.approval.approved" : "workflow.approval.rejected",
      eventPayload: { approvalId: approval.id },
      missingBranchError: decision === "approved" ? null : (note ?? "Approval rad etildi"),
    })
  }

  private async resumeAfterDecision(params: {
    workspaceId: string
    executionId: string
    waitingFor: "approval" | "form_request"
    branchIndex: 0 | 1
    eventName: string
    eventPayload: Record<string, unknown>
    /** Keyingi branch yo'q bo'lsa execution shu xato bilan yakunlanadi (null — muvaffaqiyatli) */
    missingBranchError: string | null
    extras?: { formSubmission?: JsonObject }
  }): Promise<WorkflowExecutionDetails | null> {
    const { workspaceId, executionId } = params
    const execution = await repository.findExecutionRecord(workspaceId, executionId)
    // Execution aynan shu so'rovni kutmayotgan bo'lsa (yakunlangan / boshqa qadamda) davom ettirmaymiz.
    if (!execution || execution.waitingFor !== params.waitingFor || !execution.currentNodeId) {
      return repository.findExecutionById(workspaceId, executionId)
    }
    const workflow = await repository.findWorkflowById(workspaceId, execution.workflowId)
    if (!workflow) {
      return repository.findExecutionById(workspaceId, executionId)
    }
    const node = getNodeMap(workflow).get(execution.currentNodeId)
    const nextNodeId = node?.nextNodes[params.branchIndex] ?? null
    if (!node || !nextNodeId) {
      await finalizeExecution(execution.id, params.missingBranchError ?? undefined)
      return repository.findExecutionById(workspaceId, executionId)
    }
    const snapshot = await repository.resolveEntitySnapshot(execution.entityType ?? "", workspaceId, execution.entityId ?? "")
    if (!snapshot) {
      await finalizeExecution(execution.id, "Workflow entity topilmadi")
      return repository.findExecutionById(workspaceId, executionId)
    }

    await continueFromNode(workflow, execution, {
      event: {
        name: params.eventName,
        workspaceId,
        entityType: "deal",
        entityId: snapshot.id,
        payload: params.eventPayload,
      },
      snapshot,
    }, nextNodeId, params.extras)

    return repository.findExecutionById(workspaceId, executionId)
  }
}

export const workflowService = new WorkflowService()

export async function handleWorkflowsForEvent(event: AppEvent): Promise<void> {
  await workflowService.handleEvent(event)
}

export async function processWorkflowResumeJob(job: WorkflowResumeJob): Promise<void> {
  await workflowService.processResumeJob(job)
}
