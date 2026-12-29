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
const decideApproval = vi.fn()
const findApprovalForWorkflow = vi.fn()
const createFormRequest = vi.fn()
const submitFormRequest = vi.fn()
const findFormRequestForWorkflow = vi.fn()
const findWorkspaceMemberUserIds = vi.fn()
const isWorkspaceMember = vi.fn()
const findWorkspaceOrgUnitIds = vi.fn()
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
const isWorkspaceModuleEnabled = vi.fn()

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
  decideApproval,
  findApprovalForWorkflow,
  createFormRequest,
  submitFormRequest,
  findFormRequestForWorkflow,
  findWorkspaceMemberUserIds,
  isWorkspaceMember,
  findWorkspaceOrgUnitIds,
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
  AUTOMATION_MAX_DEPTH: 3,
  getAutomationDepth: (event: { payload?: Record<string, unknown> } | null | undefined) => {
    const raw = event?.payload?.automationDepth
    return typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0
  },
}))

vi.mock("@/lib/server/services/org-structure", () => ({
  orgStructureService: {
    resolveManagerUserId,
    resolveMembershipOrgUnitId,
  },
}))

vi.mock("@/lib/server/workspace-settings", () => ({
  isWorkspaceModuleEnabled,
}))

vi.mock("@/lib/server/logger", () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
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
    decidedByUserId: overrides.decidedByUserId ?? null,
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
    submittedByUserId: overrides.submittedByUserId ?? null,
  }
}

const OWNER_ACTOR = { userId: "owner-1", isWorkspaceAdmin: false }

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
    decideApproval.mockResolvedValue(true)
    findApprovalForWorkflow.mockResolvedValue(null)
    createFormRequest.mockResolvedValue(createFormRequestRecord({}))
    submitFormRequest.mockResolvedValue(true)
    findFormRequestForWorkflow.mockResolvedValue(null)
    findWorkspaceMemberUserIds.mockImplementation(async (_workspaceId: string, userIds: string[]) => new Set(userIds))
    isWorkspaceMember.mockResolvedValue(true)
    findWorkspaceOrgUnitIds.mockImplementation(async (_workspaceId: string, orgUnitIds: string[]) => new Set(orgUnitIds))
    isWorkspaceModuleEnabled.mockResolvedValue(true)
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
    findApprovalForWorkflow.mockResolvedValue(createApprovalRecord({ id: "approval-1", executionId: "exec-approval" }))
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

    await service.approve("ws-1", "wf-1", "approval-1", "looks good", OWNER_ACTOR)

    expect(findApprovalForWorkflow).toHaveBeenCalledWith("ws-1", "wf-1", "approval-1")
    expect(decideApproval).toHaveBeenCalledWith(
      "ws-1",
      "approval-1",
      expect.objectContaining({
        status: "approved",
        decisionNote: "looks good",
        decidedByUserId: "owner-1",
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
    findFormRequestForWorkflow.mockResolvedValue(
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

    await service.submitForm("ws-1", "wf-1", "form-1", { choice: "yes" }, OWNER_ACTOR)

    expect(submitFormRequest).toHaveBeenCalledWith(
      "ws-1",
      "form-1",
      expect.objectContaining({
        submissionJson: { choice: "yes" },
        submittedByUserId: "owner-1",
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

  describe("approval / form decision security", () => {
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

    beforeEach(() => {
      findExecutionRecord.mockResolvedValue(
        createExecutionRecord({
          id: "exec-approval",
          status: "waiting",
          currentNodeId: "node-approval",
          waitingFor: "approval",
        })
      )
      findWorkflowById.mockResolvedValue(createWorkflowRecord({ nodes: [approvalNode, approvedNode, rejectedNode] }))
      findExecutionById.mockResolvedValue(createExecutionDetails({ id: "exec-approval" }))
    })

    it("rejects approval by a user who is not the target (403) without touching state", async () => {
      findApprovalForWorkflow.mockResolvedValue(
        createApprovalRecord({ id: "approval-1", executionId: "exec-approval", targetUserId: "owner-1" })
      )

      const { WorkflowService, WorkflowServiceError } = await import("@/lib/server/services/workflow")
      const service = new WorkflowService()

      const error = await service
        .approve("ws-1", "wf-1", "approval-1", null, { userId: "intruder-1", isWorkspaceAdmin: false })
        .catch((err: unknown) => err)

      expect(error).toBeInstanceOf(WorkflowServiceError)
      expect((error as InstanceType<typeof WorkflowServiceError>).status).toBe(403)
      expect(decideApproval).not.toHaveBeenCalled()
      expect(updateExecutionStep).not.toHaveBeenCalled()
      expect(createWorkflowNotification).not.toHaveBeenCalled()
    })

    it("returns 404 when the approval does not belong to this workspace/workflow", async () => {
      findApprovalForWorkflow.mockResolvedValue(null)

      const { WorkflowService } = await import("@/lib/server/services/workflow")
      const service = new WorkflowService()

      await expect(
        service.approve("ws-1", "wf-other", "approval-1", null, OWNER_ACTOR)
      ).rejects.toMatchObject({ status: 404 })
      expect(findApprovalForWorkflow).toHaveBeenCalledWith("ws-1", "wf-other", "approval-1")
      expect(decideApproval).not.toHaveBeenCalled()
    })

    it("returns 409 for an already decided approval", async () => {
      findApprovalForWorkflow.mockResolvedValue(
        createApprovalRecord({ id: "approval-1", executionId: "exec-approval", status: "approved" })
      )

      const { WorkflowService } = await import("@/lib/server/services/workflow")
      const service = new WorkflowService()

      await expect(
        service.approve("ws-1", "wf-1", "approval-1", null, OWNER_ACTOR)
      ).rejects.toMatchObject({ status: 409 })
      expect(decideApproval).not.toHaveBeenCalled()
      expect(createWorkflowNotification).not.toHaveBeenCalled()
    })

    it("returns 409 and does not resume when a concurrent request already decided it", async () => {
      findApprovalForWorkflow.mockResolvedValue(
        createApprovalRecord({ id: "approval-1", executionId: "exec-approval" })
      )
      decideApproval.mockResolvedValue(false)

      const { WorkflowService } = await import("@/lib/server/services/workflow")
      const service = new WorkflowService()

      await expect(
        service.approve("ws-1", "wf-1", "approval-1", null, OWNER_ACTOR)
      ).rejects.toMatchObject({ status: 409 })
      expect(updateExecutionStep).not.toHaveBeenCalled()
      expect(updateExecution).not.toHaveBeenCalled()
      expect(createWorkflowNotification).not.toHaveBeenCalled()
    })

    it("allows a workspace admin to decide an approval targeted at someone else", async () => {
      findApprovalForWorkflow.mockResolvedValue(
        createApprovalRecord({ id: "approval-1", executionId: "exec-approval", targetUserId: "owner-1" })
      )

      const { WorkflowService } = await import("@/lib/server/services/workflow")
      const service = new WorkflowService()

      await service.approve("ws-1", "wf-1", "approval-1", null, { userId: "admin-1", isWorkspaceAdmin: true })

      expect(decideApproval).toHaveBeenCalledWith(
        "ws-1",
        "approval-1",
        expect.objectContaining({ status: "approved", decidedByUserId: "admin-1" })
      )
      expect(createWorkflowNotification).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Approved" })
      )
    })

    it("allows the current manager of the target org unit to decide", async () => {
      findApprovalForWorkflow.mockResolvedValue(
        createApprovalRecord({
          id: "approval-1",
          executionId: "exec-approval",
          targetType: "org_manager",
          targetUserId: "old-manager",
          targetOrgUnitId: "org-1",
        })
      )
      resolveManagerUserId.mockResolvedValue("new-manager")

      const { WorkflowService } = await import("@/lib/server/services/workflow")
      const service = new WorkflowService()

      await service.reject("ws-1", "wf-1", "approval-1", "no", { userId: "new-manager", isWorkspaceAdmin: false })

      expect(resolveManagerUserId).toHaveBeenCalledWith("ws-1", "org-1")
      expect(decideApproval).toHaveBeenCalledWith(
        "ws-1",
        "approval-1",
        expect.objectContaining({ status: "rejected", decisionNote: "no", decidedByUserId: "new-manager" })
      )
      expect(updateExecutionStep).toHaveBeenCalledWith(
        "step-approval",
        expect.objectContaining({ status: "failed", output: { decision: "rejected" } })
      )
      expect(createWorkflowNotification).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Rejected", dedupeKey: "exec-approval:node-rejected" })
      )
    })

    it("does not resume an execution that is no longer waiting for the approval", async () => {
      findApprovalForWorkflow.mockResolvedValue(
        createApprovalRecord({ id: "approval-1", executionId: "exec-approval" })
      )
      findExecutionRecord.mockResolvedValue(
        createExecutionRecord({ id: "exec-approval", status: "failed", currentNodeId: null, waitingFor: null })
      )

      const { WorkflowService } = await import("@/lib/server/services/workflow")
      const service = new WorkflowService()

      await service.approve("ws-1", "wf-1", "approval-1", null, OWNER_ACTOR)

      expect(decideApproval).toHaveBeenCalledTimes(1)
      expect(updateExecution).not.toHaveBeenCalled()
      expect(createWorkflowNotification).not.toHaveBeenCalled()
    })

    it("rejects form submission by a non-target user (403)", async () => {
      findFormRequestForWorkflow.mockResolvedValue(
        createFormRequestRecord({ id: "form-1", executionId: "exec-form", targetUserId: "owner-1" })
      )

      const { WorkflowService } = await import("@/lib/server/services/workflow")
      const service = new WorkflowService()

      await expect(
        service.submitForm("ws-1", "wf-1", "form-1", { choice: "yes" }, { userId: "intruder-1", isWorkspaceAdmin: false })
      ).rejects.toMatchObject({ status: 403 })
      expect(submitFormRequest).not.toHaveBeenCalled()
    })

    it("returns 409 for a double form submission", async () => {
      findFormRequestForWorkflow.mockResolvedValue(
        createFormRequestRecord({ id: "form-1", executionId: "exec-form" })
      )
      submitFormRequest.mockResolvedValue(false)

      const { WorkflowService } = await import("@/lib/server/services/workflow")
      const service = new WorkflowService()

      await expect(
        service.submitForm("ws-1", "wf-1", "form-1", { choice: "yes" }, OWNER_ACTOR)
      ).rejects.toMatchObject({ status: 409 })
      expect(updateExecutionStep).not.toHaveBeenCalled()
    })
  })

  describe("workflow save validation", () => {
    const notifyNode = createNode({
      id: "node-notify",
      type: "send_notification",
      config: { title: "T", message: "M", targetType: "owner" },
    })

    it("rejects education triggers when the education module is disabled", async () => {
      isWorkspaceModuleEnabled.mockResolvedValue(false)

      const { WorkflowService } = await import("@/lib/server/services/workflow")
      const service = new WorkflowService()

      await expect(
        service.create({
          workspaceId: "ws-1",
          name: "Visa",
          trigger: { type: "visa_status_changed" },
          nodes: [notifyNode],
          isActive: true,
        })
      ).rejects.toMatchObject({ status: 400 })
      expect(isWorkspaceModuleEnabled).toHaveBeenCalledWith("ws-1", "education")
      expect(createWorkflow).not.toHaveBeenCalled()
    })

    it("allows education triggers when the education module is enabled", async () => {
      isWorkspaceModuleEnabled.mockResolvedValue(true)
      createWorkflow.mockResolvedValue(createWorkflowRecord({ nodes: [notifyNode] }))

      const { WorkflowService } = await import("@/lib/server/services/workflow")
      const service = new WorkflowService()

      await service.create({
        workspaceId: "ws-1",
        name: "Deadline",
        trigger: { type: "deadline_approaching" },
        nodes: [notifyNode],
        isActive: true,
      })
      expect(createWorkflow).toHaveBeenCalledTimes(1)
    })

    it("does not check the module for non-education triggers", async () => {
      createWorkflow.mockResolvedValue(createWorkflowRecord({ nodes: [notifyNode] }))

      const { WorkflowService } = await import("@/lib/server/services/workflow")
      const service = new WorkflowService()

      await service.create({
        workspaceId: "ws-1",
        name: "Deal",
        trigger: { type: "deal_created" },
        nodes: [notifyNode],
        isActive: true,
      })
      expect(isWorkspaceModuleEnabled).not.toHaveBeenCalled()
    })

    it("rejects new send_telegram nodes on create", async () => {
      const { WorkflowService } = await import("@/lib/server/services/workflow")
      const service = new WorkflowService()

      await expect(
        service.create({
          workspaceId: "ws-1",
          name: "Telegram",
          trigger: { type: "deal_created" },
          nodes: [createNode({ id: "node-tg", type: "send_telegram", config: { message: "hi" } })],
          isActive: true,
        })
      ).rejects.toMatchObject({ status: 400, message: expect.stringContaining("Telegram") })
      expect(createWorkflow).not.toHaveBeenCalled()
    })

    it("keeps an existing legacy send_telegram node on update but rejects a newly added one", async () => {
      const legacyNode = createNode({ id: "node-tg", type: "send_telegram", config: { message: "hi" } })
      findWorkflowById.mockResolvedValue(createWorkflowRecord({ nodes: [legacyNode] }))
      updateWorkflow.mockResolvedValue(createWorkflowRecord({ nodes: [legacyNode] }))

      const { WorkflowService } = await import("@/lib/server/services/workflow")
      const service = new WorkflowService()

      await service.update("ws-1", "wf-1", { name: "Renamed", nodes: [legacyNode] })
      expect(updateWorkflow).toHaveBeenCalledTimes(1)

      await expect(
        service.update("ws-1", "wf-1", {
          nodes: [legacyNode, createNode({ id: "node-tg-2", type: "send_telegram", config: { message: "x" } })],
        })
      ).rejects.toMatchObject({ status: 400 })
      expect(updateWorkflow).toHaveBeenCalledTimes(1)
    })

    it("rejects node configs that reference a user outside the workspace", async () => {
      findWorkspaceMemberUserIds.mockResolvedValue(new Set<string>())

      const { WorkflowService } = await import("@/lib/server/services/workflow")
      const service = new WorkflowService()

      await expect(
        service.create({
          workspaceId: "ws-1",
          name: "Assign",
          trigger: { type: "deal_created" },
          nodes: [createNode({ id: "node-assign", type: "assign_user", config: { userId: "foreign-user" } })],
          isActive: true,
        })
      ).rejects.toMatchObject({ status: 400, message: expect.stringContaining("node-assign") })
      expect(findWorkspaceMemberUserIds).toHaveBeenCalledWith("ws-1", ["foreign-user"])
      expect(createWorkflow).not.toHaveBeenCalled()
    })

    it("rejects node configs that reference an org unit from another workspace", async () => {
      findWorkspaceOrgUnitIds.mockResolvedValue(new Set<string>())

      const { WorkflowService } = await import("@/lib/server/services/workflow")
      const service = new WorkflowService()

      await expect(
        service.create({
          workspaceId: "ws-1",
          name: "Approval",
          trigger: { type: "deal_created" },
          nodes: [
            createNode({
              id: "node-approval",
              type: "approval",
              config: { title: "Approve", targetType: "org_manager", orgUnitId: "foreign-org" },
            }),
          ],
          isActive: true,
        })
      ).rejects.toMatchObject({ status: 400 })
      expect(findWorkspaceOrgUnitIds).toHaveBeenCalledWith("ws-1", ["foreign-org"])
      expect(createWorkflow).not.toHaveBeenCalled()
    })

    it("accepts node configs whose users and org units belong to the workspace", async () => {
      createWorkflow.mockResolvedValue(createWorkflowRecord({ nodes: [] }))

      const { WorkflowService } = await import("@/lib/server/services/workflow")
      const service = new WorkflowService()

      await service.create({
        workspaceId: "ws-1",
        name: "Task",
        trigger: { type: "deal_created" },
        nodes: [createNode({ id: "node-task", type: "create_task", config: { title: "Call", userId: "member-1" } })],
        isActive: true,
      })
      expect(createWorkflow).toHaveBeenCalledTimes(1)
    })
  })

  describe("runtime guards", () => {
    it("skips legacy send_telegram nodes with a logged step and continues", async () => {
      const telegramNode = createNode({
        id: "node-tg",
        type: "send_telegram",
        config: { message: "hi" },
        nextNodes: ["node-notify"],
      })
      const notifyNode = createNode({
        id: "node-notify",
        type: "send_notification",
        config: { title: "After", message: "Continue", targetType: "owner" },
      })
      findMatchingWorkflows.mockResolvedValue([createWorkflowRecord({ nodes: [telegramNode, notifyNode] })])

      const { WorkflowService } = await import("@/lib/server/services/workflow")
      const service = new WorkflowService()

      await service.handleEvent({
        name: "deal.created",
        workspaceId: "ws-1",
        entityType: TimelineEntityType.deal,
        entityId: "deal-1",
        payload: {},
      })

      expect(emitEvent).not.toHaveBeenCalled()
      expect(createExecutionStep).toHaveBeenCalledWith(
        expect.objectContaining({
          nodeId: "node-tg",
          status: "skipped",
          error: expect.stringContaining("Telegram"),
        })
      )
      expect(createWorkflowNotification).toHaveBeenCalledWith(
        expect.objectContaining({ title: "After", dedupeKey: "exec-1:node-notify" })
      )
      expect(updateExecution).toHaveBeenLastCalledWith(
        "exec-1",
        expect.objectContaining({ status: "completed", error: null })
      )
    })

    it("skips assign_user when the configured user is no longer a workspace member", async () => {
      const assignNode = createNode({
        id: "node-assign",
        type: "assign_user",
        config: { userId: "former-member" },
      })
      findMatchingWorkflows.mockResolvedValue([createWorkflowRecord({ nodes: [assignNode] })])
      isWorkspaceMember.mockResolvedValue(false)

      const { WorkflowService } = await import("@/lib/server/services/workflow")
      const service = new WorkflowService()

      await service.handleEvent({
        name: "deal.created",
        workspaceId: "ws-1",
        entityType: TimelineEntityType.deal,
        entityId: "deal-1",
        payload: {},
      })

      expect(isWorkspaceMember).toHaveBeenCalledWith("ws-1", "former-member")
      expect(updateEntityOwner).not.toHaveBeenCalled()
      expect(createExecutionStep).toHaveBeenCalledWith(
        expect.objectContaining({ nodeId: "node-assign", status: "skipped" })
      )
      expect(updateExecution).toHaveBeenLastCalledWith(
        "exec-1",
        expect.objectContaining({ status: "completed" })
      )
    })

    it("fails (does not skip) an approval whose configured approver left the workspace", async () => {
      const approvalNode = createNode({
        id: "node-approval",
        type: "approval",
        config: { title: "Approve", targetType: "user", userId: "former-member" },
        nextNodes: ["node-next"],
      })
      const nextNode = createNode({
        id: "node-next",
        type: "send_notification",
        config: { title: "Approved", message: "x", targetType: "owner" },
      })
      findMatchingWorkflows.mockResolvedValue([createWorkflowRecord({ nodes: [approvalNode, nextNode] })])
      isWorkspaceMember.mockResolvedValue(false)

      const { WorkflowService } = await import("@/lib/server/services/workflow")
      const service = new WorkflowService()

      await service.handleEvent({
        name: "deal.created",
        workspaceId: "ws-1",
        entityType: TimelineEntityType.deal,
        entityId: "deal-1",
        payload: {},
      })

      expect(createApproval).not.toHaveBeenCalled()
      expect(createWorkflowNotification).not.toHaveBeenCalled()
      expect(updateExecution).toHaveBeenLastCalledWith(
        "exec-1",
        expect.objectContaining({ status: "failed" })
      )
    })

    it("stores the resolved org unit on org_manager approvals so the current manager can decide", async () => {
      const approvalNode = createNode({
        id: "node-approval",
        type: "approval",
        config: { title: "Approve", targetType: "org_manager" },
      })
      findMatchingWorkflows.mockResolvedValue([createWorkflowRecord({ nodes: [approvalNode] })])
      resolveMembershipOrgUnitId.mockResolvedValue("org-7")
      resolveManagerUserId.mockResolvedValue("manager-7")

      const { WorkflowService } = await import("@/lib/server/services/workflow")
      const service = new WorkflowService()

      await service.handleEvent({
        name: "deal.created",
        workspaceId: "ws-1",
        entityType: TimelineEntityType.deal,
        entityId: "deal-1",
        payload: {},
      })

      expect(createApproval).toHaveBeenCalledWith(
        expect.objectContaining({ targetUserId: "manager-7", targetOrgUnitId: "org-7" })
      )
    })

    it("ignores events that reached the automation depth limit", async () => {
      findMatchingWorkflows.mockResolvedValue([
        createWorkflowRecord({
          nodes: [createNode({ id: "node-notify", type: "send_notification", config: { title: "T", message: "M" } })],
        }),
      ])

      const { WorkflowService } = await import("@/lib/server/services/workflow")
      const service = new WorkflowService()

      await service.handleEvent({
        name: "deal.stage_changed",
        workspaceId: "ws-1",
        entityType: TimelineEntityType.deal,
        entityId: "deal-1",
        payload: { automationDepth: 3, originRuleId: "rule-1" },
      })

      expect(resolveEntitySnapshot).not.toHaveBeenCalled()
      expect(findMatchingWorkflows).not.toHaveBeenCalled()
      expect(createExecution).not.toHaveBeenCalled()

      await service.handleEvent({
        name: "deal.stage_changed",
        workspaceId: "ws-1",
        entityType: TimelineEntityType.deal,
        entityId: "deal-1",
        payload: { automationDepth: 2 },
      })

      expect(createExecution).toHaveBeenCalledTimes(1)
    })

    it("does not run education-trigger workflows when the education module is disabled", async () => {
      isWorkspaceModuleEnabled.mockResolvedValue(false)

      const { WorkflowService } = await import("@/lib/server/services/workflow")
      const service = new WorkflowService()

      await service.handleEvent({
        name: "visa.status_changed",
        workspaceId: "ws-1",
        entityType: TimelineEntityType.deal,
        entityId: "visa-1",
        payload: {},
      })

      expect(isWorkspaceModuleEnabled).toHaveBeenCalledWith("ws-1", "education")
      expect(resolveEntitySnapshot).not.toHaveBeenCalled()
      expect(findMatchingWorkflows).not.toHaveBeenCalled()
    })
  })
})
