import { createQueue } from "@/lib/server/queue"
import type { AppEvent } from "@/lib/server/events"
import { emitEvent } from "@/lib/server/events"
import { sendEmail } from "@/lib/server/email"
import { enqueueWebhookDelivery } from "@/lib/server/webhooks"
import { orgStructureService } from "@/lib/server/services/org-structure"
import type { JsonObject, JsonValue } from "@/lib/shared/json"
import * as repository from "./workflow.repository"
import type {
  WorkflowCreateInput,
  WorkflowExecutionDetails,
  WorkflowExecutionRecord,
  WorkflowNodeInput,
  WorkflowRecord,
  WorkflowResumeJob,
  WorkflowRuntimeContext,
  WorkflowUpdateInput,
  WorkflowEntitySnapshot,
} from "./workflow.types"
import { WORKFLOW_EXECUTION_QUEUE } from "./workflow.types"
import { validateWorkflowNodes } from "./workflow.validation"

const workflowExecutionQueue = createQueue<WorkflowResumeJob>(WORKFLOW_EXECUTION_QUEUE)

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

async function resolveTargetUserId(
  workspaceId: string,
  snapshot: WorkflowEntitySnapshot,
  config: JsonObject
): Promise<string | null> {
  const explicitUserId = typeof config.userId === "string" ? config.userId : null
  if (explicitUserId) {
    return explicitUserId
  }

  const targetType = typeof config.targetType === "string" ? config.targetType : "owner"
  if (targetType === "owner") {
    return snapshot.ownerId
  }

  if (targetType === "org_manager") {
    const explicitOrgUnitId = typeof config.orgUnitId === "string" ? config.orgUnitId : null
    const orgUnitId =
      explicitOrgUnitId ??
      snapshot.orgUnitId ??
      (await orgStructureService.resolveMembershipOrgUnitId(
        workspaceId,
        snapshot.branchId,
        snapshot.departmentId
      ))

    return orgStructureService.resolveManagerUserId(workspaceId, orgUnitId)
  }

  return null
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
        const targetUserId = await resolveTargetUserId(execution.workspaceId, snapshot, node.config)
        const targetOrgUnitId = typeof node.config.orgUnitId === "string" ? node.config.orgUnitId : null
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
          targetUserId,
          targetOrgUnitId,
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
        const targetUserId = await resolveTargetUserId(execution.workspaceId, snapshot, node.config)
        const targetOrgUnitId = typeof node.config.orgUnitId === "string" ? node.config.orgUnitId : null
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
          targetUserId,
          targetOrgUnitId,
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
        const targetUserId = await resolveTargetUserId(execution.workspaceId, snapshot, node.config)
        await emitEvent({
          name: "workflow.telegram.requested",
          workspaceId: execution.workspaceId,
          entityType: runtimeContext.event.entityType,
          entityId: runtimeContext.event.entityId,
          payload: {
            targetUserId,
            message: typeof node.config.message === "string" ? node.config.message : "",
            workflowId: workflow.id,
            executionId: execution.id,
          },
        })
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
        await repository.updateEntityStatus(snapshot, status)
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
          subscriptionId: `workflow:${workflow.id}:${node.id}`,
          url,
          secret: typeof node.config.secret === "string" ? node.config.secret : undefined,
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
    const error = validateWorkflowNodes(nodes, input.isActive ?? true)
    if (error) {
      throw new Error(error)
    }
    return repository.createWorkflow(input)
  }

  async update(workspaceId: string, workflowId: string, input: WorkflowUpdateInput): Promise<WorkflowRecord | null> {
    const existing = await repository.findWorkflowById(workspaceId, workflowId)
    if (!existing) {
      return null
    }

    const nodes = input.nodes ?? existing.nodes
    const isActive = input.isActive ?? existing.isActive
    const error = validateWorkflowNodes(nodes, isActive)
    if (error) {
      throw new Error(error)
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

  async approve(workspaceId: string, workflowId: string, approvalId: string, note: string | null): Promise<WorkflowExecutionDetails | null> {
    const approval = await repository.findPendingApproval(workspaceId, workflowId, approvalId)
    if (!approval) {
      return null
    }

    await repository.updateApproval(approval.id, {
      status: "approved",
      decisionNote: note,
      decidedAt: new Date(),
      decisionPayload: { decision: "approved" },
    })
    await repository.updateExecutionStep(approval.stepId, {
      status: "completed",
      output: { decision: "approved" },
      completedAt: new Date(),
    })

    const execution = await repository.findExecutionRecord(workspaceId, approval.executionId)
    if (!execution || !execution.currentNodeId) {
      return repository.findExecutionById(workspaceId, approval.executionId)
    }
    const workflow = await repository.findWorkflowById(workspaceId, execution.workflowId)
    if (!workflow) {
      return repository.findExecutionById(workspaceId, approval.executionId)
    }
    const node = getNodeMap(workflow).get(execution.currentNodeId)
    const nextNodeId = node?.nextNodes[0] ?? null
    if (!node || !nextNodeId) {
      await finalizeExecution(execution.id)
      return repository.findExecutionById(workspaceId, approval.executionId)
    }
    const snapshot = await repository.resolveEntitySnapshot(execution.entityType ?? "", workspaceId, execution.entityId ?? "")
    if (!snapshot) {
      await finalizeExecution(execution.id, "Workflow entity topilmadi")
      return repository.findExecutionById(workspaceId, approval.executionId)
    }

    await continueFromNode(workflow, execution, {
      event: {
        name: "workflow.approval.approved",
        workspaceId,
        entityType: "deal",
        entityId: snapshot.id,
        payload: {
          approvalId: approval.id,
        },
      },
      snapshot,
    }, nextNodeId)

    return repository.findExecutionById(workspaceId, approval.executionId)
  }

  async reject(workspaceId: string, workflowId: string, approvalId: string, note: string | null): Promise<WorkflowExecutionDetails | null> {
    const approval = await repository.findPendingApproval(workspaceId, workflowId, approvalId)
    if (!approval) {
      return null
    }

    await repository.updateApproval(approval.id, {
      status: "rejected",
      decisionNote: note,
      decidedAt: new Date(),
      decisionPayload: { decision: "rejected" },
    })
    await repository.updateExecutionStep(approval.stepId, {
      status: "failed",
      output: { decision: "rejected" },
      completedAt: new Date(),
    })

    const execution = await repository.findExecutionRecord(workspaceId, approval.executionId)
    if (!execution || !execution.currentNodeId) {
      return repository.findExecutionById(workspaceId, approval.executionId)
    }
    const workflow = await repository.findWorkflowById(workspaceId, execution.workflowId)
    if (!workflow) {
      return repository.findExecutionById(workspaceId, approval.executionId)
    }
    const node = getNodeMap(workflow).get(execution.currentNodeId)
    const nextNodeId = node?.nextNodes[1] ?? null
    if (!node || !nextNodeId) {
      await finalizeExecution(execution.id, note ?? "Approval rad etildi")
      return repository.findExecutionById(workspaceId, approval.executionId)
    }
    const snapshot = await repository.resolveEntitySnapshot(execution.entityType ?? "", workspaceId, execution.entityId ?? "")
    if (!snapshot) {
      await finalizeExecution(execution.id, "Workflow entity topilmadi")
      return repository.findExecutionById(workspaceId, approval.executionId)
    }

    await continueFromNode(workflow, execution, {
      event: {
        name: "workflow.approval.rejected",
        workspaceId,
        entityType: "deal",
        entityId: snapshot.id,
        payload: {
          approvalId: approval.id,
        },
      },
      snapshot,
    }, nextNodeId)

    return repository.findExecutionById(workspaceId, approval.executionId)
  }

  async submitForm(
    workspaceId: string,
    workflowId: string,
    formRequestId: string,
    submission: JsonObject
  ): Promise<WorkflowExecutionDetails | null> {
    const formRequest = await repository.findPendingFormRequest(workspaceId, workflowId, formRequestId)
    if (!formRequest) {
      return null
    }

    await repository.updateFormRequest(formRequest.id, {
      status: "submitted",
      submissionJson: submission,
      submittedAt: new Date(),
    })
    await repository.updateExecutionStep(formRequest.stepId, {
      status: "completed",
      output: submission,
      completedAt: new Date(),
    })

    const execution = await repository.findExecutionRecord(workspaceId, formRequest.executionId)
    if (!execution || !execution.currentNodeId) {
      return repository.findExecutionById(workspaceId, formRequest.executionId)
    }
    const workflow = await repository.findWorkflowById(workspaceId, execution.workflowId)
    if (!workflow) {
      return repository.findExecutionById(workspaceId, formRequest.executionId)
    }
    const node = getNodeMap(workflow).get(execution.currentNodeId)
    const nextNodeId = node?.nextNodes[0] ?? null
    if (!node || !nextNodeId) {
      await finalizeExecution(execution.id)
      return repository.findExecutionById(workspaceId, formRequest.executionId)
    }
    const snapshot = await repository.resolveEntitySnapshot(execution.entityType ?? "", workspaceId, execution.entityId ?? "")
    if (!snapshot) {
      await finalizeExecution(execution.id, "Workflow entity topilmadi")
      return repository.findExecutionById(workspaceId, formRequest.executionId)
    }

    await continueFromNode(workflow, execution, {
      event: {
        name: "workflow.form.submitted",
        workspaceId,
        entityType: "deal",
        entityId: snapshot.id,
        payload: {
          formRequestId: formRequest.id,
        },
      },
      snapshot,
    }, nextNodeId, { formSubmission: submission })

    return repository.findExecutionById(workspaceId, formRequest.executionId)
  }
}

export const workflowService = new WorkflowService()

export async function handleWorkflowsForEvent(event: AppEvent): Promise<void> {
  await workflowService.handleEvent(event)
}

export async function processWorkflowResumeJob(job: WorkflowResumeJob): Promise<void> {
  await workflowService.processResumeJob(job)
}
