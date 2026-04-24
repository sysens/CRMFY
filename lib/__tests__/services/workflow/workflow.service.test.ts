import { beforeEach, describe, expect, it, vi } from "vitest"

import { TimelineEntityType } from "@/lib/shared/prisma-enums"
import type {
  WorkflowApprovalRecord,
  WorkflowEntitySnapshot,
  WorkflowExecutionDetails,
  WorkflowExecutionRecord,
  WorkflowFormRequestRecord,
  WorkflowNodeInput,
  WorkflowRecord,
} from "@/lib/server/services/workflow"

const queueAdd = vi.fn()

const listWorkflows = vi.fn()
const findWorkflowById = vi.fn()
const findMatchingWorkflows = vi.fn()
const createWorkflow = vi.fn()
const updateWorkflow = vi.fn()
const deleteWorkflow = vi.fn()
const createExecution = vi.fn()
const updateExecution = vi.fn()
const createExecutionStep = vi.fn()
const updateExecutionStep = vi.fn()
const createApproval = vi.fn()
const updateApproval = vi.fn()
const findPendingApproval = vi.fn()
const createFormRequest = vi.fn()
const updateFormRequest = vi.fn()
const findPendingFormRequest = vi.fn()
const listExecutions = vi.fn()
const findExecutionById = vi.fn()
const findExecutionRecord = vi.fn()
const resolveEntitySnapshot = vi.fn()
const createWorkflowNotification = vi.fn()
const getUserEmail = vi.fn()
const createTaskForEntity = vi.fn()
const updateEntityOwner = vi.fn()
const updateEntityStatus = vi.fn()
const setEntityField = vi.fn()

const sendEmail = vi.fn()
const enqueueWebhookDelivery = vi.fn()
const emitEvent = vi.fn()
const resolveManagerUserId = vi.fn()
const resolveMembershipOrgUnitId = vi.fn()

vi.mock("@/lib/server/queue", () => ({
  createQueue: vi.fn(() => ({
    add: queueAdd,
  })),
}))

vi.mock("@/lib/server/services/workflow/workflow.repository", () => ({
  listWorkflows,
  findWorkflowById,
  findMatchingWorkflows,
  createWorkflow,
  updateWorkflow,
  deleteWorkflow,
  createExecution,
  updateExecution,
  createExecutionStep,
  updateExecutionStep,
  createApproval,
  updateApproval,
  findPendingApproval,
  createFormRequest,
  updateFormRequest,
  findPendingFormRequest,
  listExecutions,
  findExecutionById,
  findExecutionRecord,
  resolveEntitySnapshot,
  createWorkflowNotification,
  getUserEmail,
  createTaskForEntity,
  updateEntityOwner,
  updateEntityStatus,
  setEntityField,
}))

vi.mock("@/lib/server/email", () => ({
  sendEmail,
}))

vi.mock("@/lib/server/webhooks", () => ({
  enqueueWebhookDelivery,
}))

vi.mock("@/lib/server/events", () => ({
  emitEvent,
}))

vi.mock("@/lib/server/services/org-structure", () => ({
  orgStructureService: {
    resolveManagerUserId,
    resolveMembershipOrgUnitId,
  },
}))

function createWorkflowRecord(overrides: Partial<WorkflowRecord> & { nodes: WorkflowNodeInput[] }): WorkflowRecord {
  const now = new Date("2026-04-22T09:00:00.000Z")
  return {
    id: overrides.id ?? "wf-1",
    workspaceId: overrides.workspaceId ?? "ws-1",
    name: overrides.name ?? "Workflow",
    description: overrides.description ?? null,
    trigger: overrides.trigger ?? { type: "deal_created" },
    isActive: overrides.isActive ?? true,
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
    nodes: overrides.nodes,
    executionCount: overrides.executionCount,
  }
}

function createNode(overrides: Partial<WorkflowNodeInput> & Pick<WorkflowNodeInput, "id" | "type">): WorkflowNodeInput {
  return {
    id: overrides.id,
    type: overrides.type,
    config: overrides.config ?? {},
    position: overrides.position ?? { x: 0, y: 0 },
    nextNodes: overrides.nextNodes ?? [],
  }
}

function createExecutionRecord(overrides: Partial<WorkflowExecutionRecord>): WorkflowExecutionRecord {
  return {
    id: overrides.id ?? "exec-1",
    workspaceId: overrides.workspaceId ?? "ws-1",
    workflowId: overrides.workflowId ?? "wf-1",
    workflowName: overrides.workflowName ?? "Workflow",
    status: overrides.status ?? "running",
    entityType: overrides.entityType ?? "deal",
    entityId: overrides.entityId ?? "deal-1",
    currentNodeId: overrides.currentNodeId ?? null,
    waitingFor: overrides.waitingFor ?? null,
    waitUntil: overrides.waitUntil ?? null,
    startedAt: overrides.startedAt ?? new Date("2026-04-22T09:00:00.000Z"),
    completedAt: overrides.completedAt ?? null,
    error: overrides.error ?? null,
  }
}

function createExecutionDetails(overrides: Partial<WorkflowExecutionDetails>): WorkflowExecutionDetails {
  const base = createExecutionRecord(overrides)
  return {
    ...base,
    steps: overrides.steps ?? [],
    approvals: overrides.approvals ?? [],
    formRequests: overrides.formRequests ?? [],
  }
}

function createSnapshot(overrides: Partial<WorkflowEntitySnapshot>): WorkflowEntitySnapshot {
  return {
    type: overrides.type ?? "deal",
    id: overrides.id ?? "deal-1",
    workspaceId: overrides.workspaceId ?? "ws-1",
    ownerId: overrides.ownerId ?? "owner-1",
    branchId: overrides.branchId ?? null,
    departmentId: overrides.departmentId ?? null,
    orgUnitId: overrides.orgUnitId ?? null,
    values: overrides.values ?? {
      id: "deal-1",
      status: "open",
      pipelineId: "pipeline-1",
      stageId: "stage-1",
    },
  }
}

function createApprovalRecord(overrides: Partial<WorkflowApprovalRecord>): WorkflowApprovalRecord {
  return {
    id: overrides.id ?? "approval-1",
    workspaceId: overrides.workspaceId ?? "ws-1",
    executionId: overrides.executionId ?? "exec-1",
    stepId: overrides.stepId ?? "step-approval",
    targetType: overrides.targetType ?? "owner",
    targetUserId: overrides.targetUserId ?? "owner-1",
    targetOrgUnitId: overrides.targetOrgUnitId ?? null,
    title: overrides.title ?? "Tasdiqlash",
    description: overrides.description ?? null,
    status: overrides.status ?? "pending",
    requestedAt: overrides.requestedAt ?? new Date("2026-04-22T09:00:00.000Z"),
    decidedAt: overrides.decidedAt ?? null,
    decisionNote: overrides.decisionNote ?? null,
  }
}

function createFormRequestRecord(overrides: Partial<WorkflowFormRequestRecord>): WorkflowFormRequestRecord {
  return {
    id: overrides.id ?? "form-1",
    workspaceId: overrides.workspaceId ?? "ws-1",
    executionId: overrides.executionId ?? "exec-1",
    stepId: overrides.stepId ?? "step-form",
    targetType: overrides.targetType ?? "owner",
    targetUserId: overrides.targetUserId ?? "owner-1",
    targetOrgUnitId: overrides.targetOrgUnitId ?? null,
    title: overrides.title ?? "Forma",
    description: overrides.description ?? null,
    status: overrides.status ?? "pending",
    formSchema: overrides.formSchema ?? {},
    submissionJson: overrides.submissionJson ?? null,
    requestedAt: overrides.requestedAt ?? new Date("2026-04-22T09:00:00.000Z"),
    submittedAt: overrides.submittedAt ?? null,
  }
}

describe("WorkflowService runtime", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    listWorkflows.mockResolvedValue([])
    findWorkflowById.mockResolvedValue(null)
    findMatchingWorkflows.mockResolvedValue([])
    createWorkflow.mockResolvedValue(null)
    updateWorkflow.mockResolvedValue(null)
    deleteWorkflow.mockResolvedValue(true)
    createExecution.mockResolvedValue(createExecutionRecord({}))
    updateExecution.mockResolvedValue(undefined)
    createExecutionStep.mockImplementation(async (input: { nodeId: string | null; nodeType: string; status: string }) => ({
      id: `${input.nodeId ?? input.nodeType}-step`,
      workspaceId: "ws-1",
      workflowId: "wf-1",
      executionId: "exec-1",
      nodeId: input.nodeId,
      nodeType: input.nodeType,
      status: input.status,
      startedAt: new Date("2026-04-22T09:00:00.000Z"),
      completedAt: null,
      input: null,
      output: null,
      error: null,
    }))
    updateExecutionStep.mockResolvedValue(undefined)
    createApproval.mockResolvedValue(createApprovalRecord({}))
    updateApproval.mockResolvedValue(undefined)
    findPendingApproval.mockResolvedValue(null)
    createFormRequest.mockResolvedValue(createFormRequestRecord({}))
    updateFormRequest.mockResolvedValue(undefined)
    findPendingFormRequest.mockResolvedValue(null)
    listExecutions.mockResolvedValue([])
    findExecutionById.mockResolvedValue(createExecutionDetails({}))
    findExecutionRecord.mockResolvedValue(createExecutionRecord({}))
    resolveEntitySnapshot.mockResolvedValue(createSnapshot({}))
    createWorkflowNotification.mockResolvedValue(undefined)
    getUserEmail.mockResolvedValue("owner@example.com")
    createTaskForEntity.mockResolvedValue(undefined)
    updateEntityOwner.mockResolvedValue(undefined)
    updateEntityStatus.mockResolvedValue(undefined)
    setEntityField.mockResolvedValue(undefined)
    sendEmail.mockResolvedValue(undefined)
    enqueueWebhookDelivery.mockResolvedValue(undefined)
    emitEvent.mockResolvedValue(undefined)
    resolveManagerUserId.mockResolvedValue("manager-1")
    resolveMembershipOrgUnitId.mockResolvedValue("org-1")
    queueAdd.mockResolvedValue(undefined)
  })

  it("executes a sequential notification workflow and completes execution", async () => {
    const notifyNode = createNode({
      id: "node-notify",
      type: "send_notification",
      config: { title: "New deal", message: "Deal created", targetType: "owner" },
    })
    const workflow = createWorkflowRecord({ nodes: [notifyNode] })
    const execution = createExecutionRecord({})

    findMatchingWorkflows.mockResolvedValue([workflow])
    createExecution.mockResolvedValue(execution)

    const { WorkflowService } = await import("@/lib/server/services/workflow")
    const service = new WorkflowService()

    await service.handleEvent({
      name: "deal.created",
      workspaceId: "ws-1",
      entityType: TimelineEntityType.deal,
      entityId: "deal-1",
      payload: {},
    })

    expect(createWorkflowNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: "ws-1",
        userId: "owner-1",
        dedupeKey: "exec-1:node-notify",
      })
    )
    expect(updateExecution).toHaveBeenCalledWith(
      "exec-1",
      expect.objectContaining({ status: "running", currentNodeId: "node-notify" })
    )
    expect(updateExecution).toHaveBeenLastCalledWith(
      "exec-1",
      expect.objectContaining({ status: "completed", currentNodeId: null })
    )
  })

  it("branches to the false path for condition nodes", async () => {
    const conditionNode = createNode({
      id: "node-condition",
      type: "condition",
      config: { field: "status", operator: "equals", value: "won" },
      nextNodes: ["node-yes", "node-no"],
    })
    const negativeNode = createNode({
      id: "node-no",
      type: "send_notification",
      config: { title: "Rejected", message: "Not won", targetType: "owner" },
    })
    const positiveNode = createNode({
      id: "node-yes",
      type: "send_notification",
      config: { title: "Approved", message: "Won", targetType: "owner" },
    })

    findMatchingWorkflows.mockResolvedValue([
      createWorkflowRecord({ nodes: [conditionNode, positiveNode, negativeNode] }),
    ])
    resolveEntitySnapshot.mockResolvedValue(
      createSnapshot({
        values: {
          status: "open",
          pipelineId: "pipeline-1",
          stageId: "stage-1",
        },
      })
    )

    const { WorkflowService } = await import("@/lib/server/services/workflow")
    const service = new WorkflowService()

    await service.handleEvent({
      name: "deal.created",
      workspaceId: "ws-1",
      entityType: TimelineEntityType.deal,
      entityId: "deal-1",
      payload: {},
    })

    expect(createExecutionStep).toHaveBeenCalledWith(
      expect.objectContaining({
        nodeId: "node-condition",
        nodeType: "condition",
        output: { result: false },
      })
    )
    expect(createWorkflowNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Rejected",
        dedupeKey: "exec-1:node-no",
      })
    )
  })

  it("pauses wait nodes and schedules resume job", async () => {
    const waitNode = createNode({
      id: "node-wait",
      type: "wait",
      config: { minutes: 15 },
      nextNodes: ["node-next"],
    })
    const nextNode = createNode({
      id: "node-next",
      type: "send_notification",
      config: { title: "Next", message: "Continue", targetType: "owner" },
    })
    findMatchingWorkflows.mockResolvedValue([
      createWorkflowRecord({ nodes: [waitNode, nextNode] }),
    ])
    createExecution.mockResolvedValue(createExecutionRecord({ id: "exec-wait" }))
    createExecutionStep.mockResolvedValueOnce({
      id: "wait-step",
      workspaceId: "ws-1",
      workflowId: "wf-1",
      executionId: "exec-wait",
      nodeId: "node-wait",
      nodeType: "wait",
      status: "waiting",
      startedAt: new Date("2026-04-22T09:00:00.000Z"),
      completedAt: null,
      input: { minutes: 15 },
      output: null,
      error: null,
    })

    const { WorkflowService } = await import("@/lib/server/services/workflow")
    const service = new WorkflowService()

    await service.handleEvent({
      name: "deal.created",
      workspaceId: "ws-1",
      entityType: TimelineEntityType.deal,
      entityId: "deal-1",
      payload: {},
    })

    expect(queueAdd).toHaveBeenCalledWith(
      "workflow:wait:exec-wait:wait-step",
      expect.objectContaining({
        workspaceId: "ws-1",
        executionId: "exec-wait",
        stepId: "wait-step",
        reason: "wait",
      }),
      expect.objectContaining({
        delay: 900000,
        maxAttempts: 3,
      })
    )
    expect(updateExecution).toHaveBeenCalledWith(
      "exec-wait",
      expect.objectContaining({
        status: "waiting",
        waitingFor: "wait",
        currentNodeId: "node-wait",
      })
    )
  })

  it("resumes wait nodes and continues to the next step", async () => {
    const waitNode = createNode({
      id: "node-wait",
      type: "wait",
      config: { minutes: 10 },
      nextNodes: ["node-notify"],
    })
    const notifyNode = createNode({
      id: "node-notify",
      type: "send_notification",
      config: { title: "Resumed", message: "After wait", targetType: "owner" },
    })
    findWorkflowById.mockResolvedValue(createWorkflowRecord({ nodes: [waitNode, notifyNode] }))
    findExecutionRecord.mockResolvedValue(
      createExecutionRecord({
        id: "exec-resume",
        currentNodeId: "node-wait",
        waitingFor: "wait",
      })
    )
    findExecutionById.mockResolvedValue(
      createExecutionDetails({
        id: "exec-resume",
        currentNodeId: null,
      })
    )

    const { WorkflowService } = await import("@/lib/server/services/workflow")
    const service = new WorkflowService()

    await service.processResumeJob({
      workspaceId: "ws-1",
      executionId: "exec-resume",
      stepId: "wait-step",
      reason: "wait",
    })

    expect(updateExecutionStep).toHaveBeenCalledWith(
      "wait-step",
      expect.objectContaining({
        status: "completed",
        output: { resumed: true },
      })
    )
    expect(createWorkflowNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Resumed",
        dedupeKey: "exec-resume:node-notify",
      })
    )
  })

  it("resumes approval workflows on approve", async () => {
    const approvalNode = createNode({
      id: "node-approval",
      type: "approval",
      config: { title: "Approve" },
      nextNodes: ["node-approved", "node-rejected"],
    })
    const approvedNode = createNode({
      id: "node-approved",
      type: "send_notification",
      config: { title: "Approved", message: "Approved flow", targetType: "owner" },
    })
    const rejectedNode = createNode({
      id: "node-rejected",
      type: "send_notification",
      config: { title: "Rejected", message: "Rejected flow", targetType: "owner" },
    })
    findPendingApproval.mockResolvedValue(createApprovalRecord({ id: "approval-1", executionId: "exec-approval" }))
    findExecutionRecord.mockResolvedValue(
      createExecutionRecord({
        id: "exec-approval",
        currentNodeId: "node-approval",
        waitingFor: "approval",
      })
    )
    findWorkflowById.mockResolvedValue(createWorkflowRecord({ nodes: [approvalNode, approvedNode, rejectedNode] }))
    findExecutionById.mockResolvedValue(
      createExecutionDetails({
        id: "exec-approval",
        currentNodeId: null,
      })
    )

    const { WorkflowService } = await import("@/lib/server/services/workflow")
    const service = new WorkflowService()

    await service.approve("ws-1", "wf-1", "approval-1", "looks good")

    expect(updateApproval).toHaveBeenCalledWith(
      "approval-1",
      expect.objectContaining({
        status: "approved",
        decisionNote: "looks good",
      })
    )
    expect(updateExecutionStep).toHaveBeenCalledWith(
      "step-approval",
      expect.objectContaining({
        status: "completed",
        output: { decision: "approved" },
      })
    )
    expect(createWorkflowNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Approved",
        dedupeKey: "exec-approval:node-approved",
      })
    )
  })

  it("resumes form requests and evaluates form data in the next condition", async () => {
    const formNode = createNode({
      id: "node-form",
      type: "request_form",
      config: {
        title: "Form",
        formSchema: {
          fields: [{ id: "choice", type: "select" }],
        },
      },
      nextNodes: ["node-condition"],
    })
    const conditionNode = createNode({
      id: "node-condition",
      type: "condition",
      config: { field: "form.choice", operator: "equals", value: "yes" },
      nextNodes: ["node-approved", "node-rejected"],
    })
    const approvedNode = createNode({
      id: "node-approved",
      type: "send_notification",
      config: { title: "Form approved", message: "Yes branch", targetType: "owner" },
    })
    const rejectedNode = createNode({
      id: "node-rejected",
      type: "send_notification",
      config: { title: "Form rejected", message: "No branch", targetType: "owner" },
    })
    findPendingFormRequest.mockResolvedValue(
      createFormRequestRecord({ id: "form-1", executionId: "exec-form" })
    )
    findExecutionRecord.mockResolvedValue(
      createExecutionRecord({
        id: "exec-form",
        currentNodeId: "node-form",
        waitingFor: "form_request",
      })
    )
    findWorkflowById.mockResolvedValue(
      createWorkflowRecord({ nodes: [formNode, conditionNode, approvedNode, rejectedNode] })
    )
    findExecutionById.mockResolvedValue(
      createExecutionDetails({
        id: "exec-form",
        currentNodeId: null,
      })
    )

    const { WorkflowService } = await import("@/lib/server/services/workflow")
    const service = new WorkflowService()

    await service.submitForm("ws-1", "wf-1", "form-1", { choice: "yes" })

    expect(updateFormRequest).toHaveBeenCalledWith(
      "form-1",
      expect.objectContaining({
        status: "submitted",
        submissionJson: { choice: "yes" },
      })
    )
    expect(createExecutionStep).toHaveBeenCalledWith(
      expect.objectContaining({
        nodeId: "node-condition",
        nodeType: "condition",
        output: { result: true },
      })
    )
    expect(createWorkflowNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Form approved",
        dedupeKey: "exec-form:node-approved",
      })
    )
  })
})
