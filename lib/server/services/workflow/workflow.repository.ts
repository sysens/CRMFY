import { Prisma } from "@prisma/client"

import { prisma } from "@/lib/server/db"
import type { JsonObject, JsonValue } from "@/lib/shared/json"
import type {
  WorkflowApprovalRecord,
  WorkflowCreateInput,
  WorkflowEntitySnapshot,
  WorkflowExecutionDetails,
  WorkflowExecutionFilters,
  WorkflowExecutionRecord,
  WorkflowExecutionStepRecord,
  WorkflowFormRequestRecord,
  WorkflowNodeInput,
  WorkflowRecord,
  WorkflowTriggerInput,
  WorkflowUpdateInput,
} from "./workflow.types"

type WorkflowRow = {
  id: string
  workspaceId: string
  name: string
  description: string | null
  trigger: JsonValue
  isActive: boolean
  createdAt: Date
  updatedAt: Date
  nodes: Array<{
    id: string
    type: string
    config: JsonValue
    position: JsonValue
    nextNodes: string[]
  }>
  _count?: {
    executions: number
  }
}

type WorkflowExecutionRow = {
  id: string
  workspaceId: string
  workflowId: string
  status: string
  entityType: string | null
  entityId: string | null
  currentNodeId: string | null
  waitingFor: string | null
  waitUntil: Date | null
  startedAt: Date
  completedAt: Date | null
  error: string | null
  workflow: {
    name: string
  }
}

type WorkflowStepRow = {
  id: string
  workspaceId: string
  workflowId: string
  executionId: string
  nodeId: string | null
  nodeType: string
  status: string
  startedAt: Date
  completedAt: Date | null
  input: JsonValue | null
  output: JsonValue | null
  error: string | null
}

type WorkflowApprovalRow = {
  id: string
  workspaceId: string
  executionId: string
  stepId: string
  targetType: string
  targetUserId: string | null
  targetOrgUnitId: string | null
  title: string | null
  description: string | null
  status: string
  requestedAt: Date
  decidedAt: Date | null
  decidedByUserId: string | null
  decisionNote: string | null
}

type WorkflowFormRequestRow = {
  id: string
  workspaceId: string
  executionId: string
  stepId: string
  targetType: string
  targetUserId: string | null
  targetOrgUnitId: string | null
  title: string | null
  description: string | null
  status: string
  formSchema: JsonValue
  submissionJson: JsonValue | null
  requestedAt: Date
  submittedAt: Date | null
  submittedByUserId: string | null
}

const workflowSelect = {
  id: true,
  workspaceId: true,
  name: true,
  description: true,
  trigger: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  nodes: {
    orderBy: {
      createdAt: "asc",
    },
    select: {
      id: true,
      type: true,
      config: true,
      position: true,
      nextNodes: true,
    },
  },
  _count: {
    select: {
      executions: true,
    },
  },
} as const

function toTriggerJson(trigger: WorkflowTriggerInput): Prisma.InputJsonObject {
  return {
    type: trigger.type,
    ...(trigger.config ? { config: trigger.config as Prisma.InputJsonValue } : {}),
  }
}

function toJsonObject(value: JsonValue): JsonObject {
  return (value ?? {}) as JsonObject
}

function mapNode(node: WorkflowRow["nodes"][number]): WorkflowNodeInput {
  return {
    id: node.id,
    type: node.type as WorkflowNodeInput["type"],
    config: toJsonObject(node.config),
    position: (node.position as { x: number; y: number }) ?? { x: 0, y: 0 },
    nextNodes: node.nextNodes,
  }
}

function mapTrigger(trigger: JsonValue): WorkflowTriggerInput {
  const value = (trigger as { type?: string; config?: JsonObject }) ?? {}
  return {
    type: (value.type ?? "deal_created") as WorkflowTriggerInput["type"],
    config: value.config,
  }
}

function mapWorkflow(row: WorkflowRow): WorkflowRecord {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    name: row.name,
    description: row.description,
    trigger: mapTrigger(row.trigger),
    isActive: row.isActive,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    nodes: row.nodes.map(mapNode),
    executionCount: row._count?.executions,
  }
}

function mapExecution(row: WorkflowExecutionRow): WorkflowExecutionRecord {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    workflowId: row.workflowId,
    workflowName: row.workflow.name,
    status: row.status,
    entityType: row.entityType,
    entityId: row.entityId,
    currentNodeId: row.currentNodeId,
    waitingFor: row.waitingFor,
    waitUntil: row.waitUntil,
    startedAt: row.startedAt,
    completedAt: row.completedAt,
    error: row.error,
  }
}

function mapStep(row: WorkflowStepRow): WorkflowExecutionStepRecord {
  return row
}

function mapApproval(row: WorkflowApprovalRow): WorkflowApprovalRecord {
  return row
}

function mapFormRequest(row: WorkflowFormRequestRow): WorkflowFormRequestRecord {
  return row
}

export async function listWorkflows(workspaceId: string): Promise<WorkflowRecord[]> {
  const rows = (await prisma.workflow.findMany({
    where: { workspaceId },
    select: workflowSelect,
    orderBy: { updatedAt: "desc" },
  })) as WorkflowRow[]

  return rows.map(mapWorkflow)
}

export async function findWorkflowById(workspaceId: string, workflowId: string): Promise<WorkflowRecord | null> {
  const row = (await prisma.workflow.findFirst({
    where: { id: workflowId, workspaceId },
    select: workflowSelect,
  })) as WorkflowRow | null

  return row ? mapWorkflow(row) : null
}

export async function findMatchingWorkflows(workspaceId: string, triggerType: string): Promise<WorkflowRecord[]> {
  const rows = (await prisma.workflow.findMany({
    where: {
      workspaceId,
      isActive: true,
      trigger: {
        path: ["type"],
        equals: triggerType,
      },
    },
    select: workflowSelect,
    orderBy: { updatedAt: "desc" },
  })) as WorkflowRow[]

  return rows.map(mapWorkflow)
}

export async function createWorkflow(input: WorkflowCreateInput): Promise<WorkflowRecord> {
  const created = await prisma.$transaction(async (tx) => {
    const workflow = await tx.workflow.create({
      data: {
        workspaceId: input.workspaceId,
        name: input.name,
        description: input.description ?? null,
        trigger: toTriggerJson(input.trigger),
        isActive: input.isActive ?? true,
      },
      select: { id: true },
    })

    if (input.nodes?.length) {
      await tx.workflowNode.createMany({
        data: input.nodes.map((node) => ({
          id: node.id,
          workflowId: workflow.id,
          type: node.type,
          config: node.config as Prisma.InputJsonValue,
          position: node.position as Prisma.InputJsonValue,
          nextNodes: node.nextNodes,
        })),
      })
    }

    return (await tx.workflow.findFirstOrThrow({
      where: { id: workflow.id, workspaceId: input.workspaceId },
      select: workflowSelect,
    })) as WorkflowRow
  })

  return mapWorkflow(created)
}

export async function updateWorkflow(
  workspaceId: string,
  workflowId: string,
  input: WorkflowUpdateInput
): Promise<WorkflowRecord | null> {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.workflow.findFirst({
      where: { id: workflowId, workspaceId },
      select: { id: true },
    })
    if (!existing) {
      return null
    }

    await tx.workflow.update({
      where: { id: workflowId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.trigger !== undefined ? { trigger: toTriggerJson(input.trigger) } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
    })

    if (input.nodes !== undefined) {
      await tx.workflowNode.deleteMany({
        where: { workflowId },
      })

      if (input.nodes.length > 0) {
        await tx.workflowNode.createMany({
          data: input.nodes.map((node) => ({
            id: node.id,
            workflowId,
            type: node.type,
            config: node.config as Prisma.InputJsonValue,
            position: node.position as Prisma.InputJsonValue,
            nextNodes: node.nextNodes,
          })),
        })
      }
    }

    const row = (await tx.workflow.findFirst({
      where: { id: workflowId, workspaceId },
      select: workflowSelect,
    })) as WorkflowRow | null

    return row ? mapWorkflow(row) : null
  })
}

export async function deleteWorkflow(workspaceId: string, workflowId: string): Promise<boolean> {
  const deleted = await prisma.workflow.deleteMany({
    where: { id: workflowId, workspaceId },
  })
  return deleted.count > 0
}

export async function createExecution(params: {
  workspaceId: string
  workflowId: string
  entityType: string
  entityId: string
  triggeredBy: JsonObject
}): Promise<WorkflowExecutionRecord> {
  const row = (await prisma.workflowExecution.create({
    data: {
      workspaceId: params.workspaceId,
      workflowId: params.workflowId,
      entityType: params.entityType,
      entityId: params.entityId,
      triggeredBy: params.triggeredBy as Prisma.InputJsonValue,
    },
    include: {
      workflow: {
        select: {
          name: true,
        },
      },
    },
  })) as WorkflowExecutionRow

  return mapExecution(row)
}

export async function updateExecution(executionId: string, data: {
  status?: string
  waitingFor?: string | null
  waitUntil?: Date | null
  currentNodeId?: string | null
  completedAt?: Date | null
  error?: string | null
}): Promise<void> {
  await prisma.workflowExecution.update({
    where: { id: executionId },
    data,
  })
}

export async function createExecutionStep(input: {
  workspaceId: string
  workflowId: string
  executionId: string
  nodeId: string | null
  nodeType: string
  status: string
  input?: JsonValue | null
  output?: JsonValue | null
  error?: string | null
  completedAt?: Date | null
}): Promise<WorkflowExecutionStepRecord> {
  const row = (await prisma.workflowExecutionStep.create({
    data: {
      workspaceId: input.workspaceId,
      workflowId: input.workflowId,
      executionId: input.executionId,
      nodeId: input.nodeId,
      nodeType: input.nodeType,
      status: input.status,
      input: input.input === undefined ? Prisma.JsonNull : (input.input as Prisma.InputJsonValue),
      output: input.output === undefined ? Prisma.JsonNull : (input.output as Prisma.InputJsonValue),
      error: input.error ?? null,
      ...(input.completedAt ? { completedAt: input.completedAt } : {}),
    },
  })) as WorkflowStepRow

  return mapStep(row)
}

export async function updateExecutionStep(stepId: string, data: {
  status?: string
  output?: JsonValue | null
  error?: string | null
  completedAt?: Date | null
}): Promise<void> {
  await prisma.workflowExecutionStep.update({
    where: { id: stepId },
    data: {
      ...(data.status !== undefined ? { status: data.status } : {}),
      ...(data.output !== undefined ? { output: data.output as Prisma.InputJsonValue } : {}),
      ...(data.error !== undefined ? { error: data.error } : {}),
      ...(data.completedAt !== undefined ? { completedAt: data.completedAt } : {}),
    },
  })
}

export async function createApproval(input: {
  workspaceId: string
  executionId: string
  stepId: string
  targetType: string
  targetUserId: string | null
  targetOrgUnitId: string | null
  title: string | null
  description: string | null
}): Promise<WorkflowApprovalRecord> {
  const row = (await prisma.workflowApproval.create({
    data: input,
  })) as WorkflowApprovalRow

  return mapApproval(row)
}

/**
 * Approval'ni atomik ravishda hal qiladi: faqat hali `pending` bo'lsa yangilanadi.
 * Parallel/takroriy so'rovlarda faqat bittasi `true` oladi (execution ikki marta davom etmasligi uchun).
 */
export async function decideApproval(workspaceId: string, approvalId: string, data: {
  status: "approved" | "rejected"
  decisionNote: string | null
  decidedAt: Date
  decidedByUserId: string
  decisionPayload: JsonValue | null
}): Promise<boolean> {
  const result = await prisma.workflowApproval.updateMany({
    where: { id: approvalId, workspaceId, status: "pending" },
    data: {
      status: data.status,
      decisionNote: data.decisionNote,
      decidedAt: data.decidedAt,
      decidedByUserId: data.decidedByUserId,
      decisionPayload: data.decisionPayload as Prisma.InputJsonValue,
    },
  })
  return result.count === 1
}

/** Workspace + workflow doirasidagi approval (statusidan qat'i nazar). */
export async function findApprovalForWorkflow(workspaceId: string, workflowId: string, approvalId: string): Promise<WorkflowApprovalRecord | null> {
  const row = (await prisma.workflowApproval.findFirst({
    where: {
      id: approvalId,
      workspaceId,
      execution: {
        workflowId,
        workspaceId,
      },
    },
  })) as WorkflowApprovalRow | null

  return row ? mapApproval(row) : null
}

export async function createFormRequest(input: {
  workspaceId: string
  executionId: string
  stepId: string
  targetType: string
  targetUserId: string | null
  targetOrgUnitId: string | null
  title: string | null
  description: string | null
  formSchema: JsonValue
}): Promise<WorkflowFormRequestRecord> {
  const row = (await prisma.workflowFormRequest.create({
    data: {
      ...input,
      formSchema: input.formSchema as Prisma.InputJsonValue,
    },
  })) as WorkflowFormRequestRow

  return mapFormRequest(row)
}

/**
 * Form so'rovini atomik ravishda `pending` → `submitted` holatiga o'tkazadi.
 * Faqat bitta (birinchi) so'rov `true` oladi.
 */
export async function submitFormRequest(workspaceId: string, formRequestId: string, data: {
  submissionJson: JsonValue
  submittedAt: Date
  submittedByUserId: string
}): Promise<boolean> {
  const result = await prisma.workflowFormRequest.updateMany({
    where: { id: formRequestId, workspaceId, status: "pending" },
    data: {
      status: "submitted",
      submissionJson: data.submissionJson as Prisma.InputJsonValue,
      submittedAt: data.submittedAt,
      submittedByUserId: data.submittedByUserId,
    },
  })
  return result.count === 1
}

/** Workspace + workflow doirasidagi form so'rovi (statusidan qat'i nazar). */
export async function findFormRequestForWorkflow(
  workspaceId: string,
  workflowId: string,
  formRequestId: string
): Promise<WorkflowFormRequestRecord | null> {
  const row = (await prisma.workflowFormRequest.findFirst({
    where: {
      id: formRequestId,
      workspaceId,
      execution: {
        workflowId,
        workspaceId,
      },
    },
  })) as WorkflowFormRequestRow | null

  return row ? mapFormRequest(row) : null
}

/** Berilgan userId'lardan qaysilari workspace a'zosi ekanini qaytaradi. */
export async function findWorkspaceMemberUserIds(workspaceId: string, userIds: string[]): Promise<Set<string>> {
  if (userIds.length === 0) {
    return new Set()
  }
  const rows = await prisma.workspaceMember.findMany({
    where: { workspaceId, userId: { in: userIds } },
    select: { userId: true },
  })
  return new Set(rows.map((row) => row.userId))
}

export async function isWorkspaceMember(workspaceId: string, userId: string): Promise<boolean> {
  const member = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    select: { id: true },
  })
  return Boolean(member)
}

/** Berilgan org unit ID'laridan qaysilari shu workspace'ga tegishli ekanini qaytaradi. */
export async function findWorkspaceOrgUnitIds(workspaceId: string, orgUnitIds: string[]): Promise<Set<string>> {
  if (orgUnitIds.length === 0) {
    return new Set()
  }
  const rows = await prisma.orgUnit.findMany({
    where: { workspaceId, id: { in: orgUnitIds } },
    select: { id: true },
  })
  return new Set(rows.map((row) => row.id))
}

export async function listExecutions(filters: WorkflowExecutionFilters): Promise<WorkflowExecutionRecord[]> {
  const rows = (await prisma.workflowExecution.findMany({
    where: {
      workspaceId: filters.workspaceId,
      ...(filters.workflowId ? { workflowId: filters.workflowId } : {}),
      ...(filters.status ? { status: filters.status } : {}),
    },
    include: {
      workflow: {
        select: {
          name: true,
        },
      },
    },
    orderBy: { startedAt: "desc" },
    take: 50,
  })) as WorkflowExecutionRow[]

  return rows.map(mapExecution)
}

export async function findExecutionById(workspaceId: string, executionId: string): Promise<WorkflowExecutionDetails | null> {
  const row = await prisma.workflowExecution.findFirst({
    where: {
      id: executionId,
      workspaceId,
    },
    include: {
      workflow: {
        select: {
          name: true,
          nodes: {
            orderBy: { createdAt: "asc" },
            select: {
              id: true,
              type: true,
              config: true,
              position: true,
              nextNodes: true,
            },
          },
        },
      },
      steps: {
        orderBy: { startedAt: "asc" },
      },
      approvals: {
        orderBy: { requestedAt: "desc" },
      },
      formRequests: {
        orderBy: { requestedAt: "desc" },
      },
    },
  })

  if (!row) {
    return null
  }

  return {
    ...mapExecution(row as WorkflowExecutionRow),
    steps: (row.steps as WorkflowStepRow[]).map(mapStep),
    approvals: (row.approvals as WorkflowApprovalRow[]).map(mapApproval),
    formRequests: (row.formRequests as WorkflowFormRequestRow[]).map(mapFormRequest),
  }
}

export async function findExecutionWorkflow(workspaceId: string, executionId: string): Promise<WorkflowRecord | null> {
  const execution = await prisma.workflowExecution.findFirst({
    where: {
      id: executionId,
      workspaceId,
    },
    select: {
      workflowId: true,
    },
  })
  if (!execution) {
    return null
  }

  return findWorkflowById(workspaceId, execution.workflowId)
}

export async function findExecutionRecord(workspaceId: string, executionId: string): Promise<WorkflowExecutionRecord | null> {
  const row = (await prisma.workflowExecution.findFirst({
    where: { id: executionId, workspaceId },
    include: {
      workflow: {
        select: {
          name: true,
        },
      },
    },
  })) as WorkflowExecutionRow | null

  return row ? mapExecution(row) : null
}

export async function resolveEntitySnapshot(entityType: string, workspaceId: string, entityId: string): Promise<WorkflowEntitySnapshot | null> {
  if (entityType === "deal") {
    const deal = await prisma.deal.findFirst({
      where: { id: entityId, workspaceId },
      include: {
        pipeline: {
          select: {
            departmentId: true,
          },
        },
      },
    })
    if (!deal) return null
    return {
      type: "deal",
      id: deal.id,
      workspaceId: deal.workspaceId,
      ownerId: deal.ownerId,
      branchId: deal.branchId,
      departmentId: deal.pipeline.departmentId ?? null,
      orgUnitId: null,
      values: {
        id: deal.id,
        status: deal.status,
        title: deal.title,
        stageId: deal.stageId,
        pipelineId: deal.pipelineId,
        valueCents: deal.valueCents,
        currency: deal.currency,
        tags: deal.tags,
      },
    }
  }

  if (entityType === "lead") {
    const lead = await prisma.lead.findFirst({
      where: { id: entityId, workspaceId },
      select: {
        id: true,
        workspaceId: true,
        ownerId: true,
        status: true,
        title: true,
        firstName: true,
        lastName: true,
        name: true,
        phone: true,
        email: true,
      },
    })
    if (!lead) return null
    return {
      type: "lead",
      id: lead.id,
      workspaceId: lead.workspaceId,
      ownerId: lead.ownerId,
      branchId: null,
      departmentId: null,
      orgUnitId: null,
      values: {
        id: lead.id,
        status: lead.status,
        title: lead.title,
        firstName: lead.firstName,
        lastName: lead.lastName,
        name: lead.name,
        phone: lead.phone,
        email: lead.email,
      },
    }
  }

  if (entityType === "application") {
    const application = await prisma.application.findFirst({
      where: { id: entityId, workspaceId },
      select: {
        id: true,
        workspaceId: true,
        status: true,
        visaStatus: true,
        deal: {
          select: {
            ownerId: true,
            branchId: true,
            pipeline: {
              select: {
                departmentId: true,
              },
            },
          },
        },
      },
    })
    if (!application) return null
    return {
      type: "application",
      id: application.id,
      workspaceId: application.workspaceId,
      ownerId: application.deal?.ownerId ?? null,
      branchId: application.deal?.branchId ?? null,
      departmentId: application.deal?.pipeline.departmentId ?? null,
      orgUnitId: null,
      values: {
        id: application.id,
        status: application.status,
        visaStatus: application.visaStatus,
      },
    }
  }

  if (entityType === "visa_application") {
    const visa = await prisma.visaApplication.findFirst({
      where: { id: entityId, workspaceId },
      select: {
        id: true,
        workspaceId: true,
        status: true,
        application: {
          select: {
            status: true,
            deal: {
              select: {
                ownerId: true,
                branchId: true,
                pipeline: {
                  select: {
                    departmentId: true,
                  },
                },
              },
            },
          },
        },
      },
    })
    if (!visa) return null
    return {
      type: "visa_application",
      id: visa.id,
      workspaceId: visa.workspaceId,
      ownerId: visa.application.deal?.ownerId ?? null,
      branchId: visa.application.deal?.branchId ?? null,
      departmentId: visa.application.deal?.pipeline.departmentId ?? null,
      orgUnitId: null,
      values: {
        id: visa.id,
        status: visa.status,
        applicationStatus: visa.application.status,
      },
    }
  }

  if (entityType === "deadline") {
    const deadline = await prisma.applicationDeadline.findFirst({
      where: { id: entityId, workspaceId },
      select: {
        id: true,
        workspaceId: true,
        title: true,
        dueDate: true,
        isCompleted: true,
        application: {
          select: {
            deal: {
              select: {
                ownerId: true,
                branchId: true,
                pipeline: {
                  select: {
                    departmentId: true,
                  },
                },
              },
            },
          },
        },
      },
    })
    if (!deadline) return null
    return {
      type: "deadline",
      id: deadline.id,
      workspaceId: deadline.workspaceId,
      ownerId: deadline.application.deal?.ownerId ?? null,
      branchId: deadline.application.deal?.branchId ?? null,
      departmentId: deadline.application.deal?.pipeline.departmentId ?? null,
      orgUnitId: null,
      values: {
        id: deadline.id,
        title: deadline.title,
        dueDate: deadline.dueDate.toISOString(),
        isCompleted: deadline.isCompleted,
      },
    }
  }

  return null
}

export async function createWorkflowNotification(input: {
  workspaceId: string
  userId: string
  title: string
  body: string
  link?: string | null
  dedupeKey?: string | null
}): Promise<void> {
  await prisma.notification.create({
    data: {
      workspaceId: input.workspaceId,
      userId: input.userId,
      title: input.title,
      body: input.body,
      type: "workflow",
      link: input.link ?? null,
      dedupeKey: input.dedupeKey ?? null,
    },
  })
}

export async function getUserEmail(userId: string): Promise<string | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true },
  })
  return user?.email ?? null
}

export async function createTaskForEntity(input: {
  workspaceId: string
  ownerId: string
  entityType: string
  entityId: string
  title: string
  description?: string | null
  dueAt?: Date | null
}): Promise<void> {
  const common = {
    workspaceId: input.workspaceId,
    ownerId: input.ownerId,
    type: "call" as const,
    dueAt: input.dueAt ?? new Date(),
    title: input.title,
    description: input.description ?? null,
  }

  if (input.entityType === "deal") {
    await prisma.task.create({
      data: {
        ...common,
        dealId: input.entityId,
      },
    })
    return
  }

  if (input.entityType === "lead") {
    await prisma.task.create({
      data: {
        ...common,
        leadId: input.entityId,
      },
    })
    return
  }

  if (input.entityType === "application") {
    const application = await prisma.application.findFirst({
      where: { id: input.entityId, workspaceId: input.workspaceId },
      select: { dealId: true, contactId: true },
    })
    await prisma.task.create({
      data: {
        ...common,
        ...(application?.dealId ? { dealId: application.dealId } : {}),
        ...(application?.contactId ? { contactId: application.contactId } : {}),
      },
    })
    return
  }

  if (input.entityType === "deadline") {
    const deadline = await prisma.applicationDeadline.findFirst({
      where: { id: input.entityId, workspaceId: input.workspaceId },
      select: {
        application: {
          select: {
            dealId: true,
            contactId: true,
          },
        },
      },
    })
    await prisma.task.create({
      data: {
        ...common,
        ...(deadline?.application.dealId ? { dealId: deadline.application.dealId } : {}),
        ...(deadline?.application.contactId ? { contactId: deadline.application.contactId } : {}),
      },
    })
  }
}

export async function updateEntityOwner(
  snapshot: WorkflowEntitySnapshot,
  ownerId: string
): Promise<void> {
  if (snapshot.type === "deal") {
    await prisma.deal.update({
      where: { id: snapshot.id },
      data: { ownerId },
    })
    return
  }

  if (snapshot.type === "lead") {
    await prisma.lead.update({
      where: { id: snapshot.id },
      data: { ownerId },
    })
    return
  }

  if (snapshot.type === "application") {
    const application = await prisma.application.findFirst({
      where: { id: snapshot.id, workspaceId: snapshot.workspaceId },
      select: { dealId: true },
    })
    if (application?.dealId) {
      await prisma.deal.update({
        where: { id: application.dealId },
        data: { ownerId },
      })
    }
  }
}

export async function updateEntityStatus(snapshot: WorkflowEntitySnapshot, status: string): Promise<void> {
  const statusChangedAt = snapshot.values.status === status ? undefined : new Date()

  if (snapshot.type === "deal") {
    await prisma.deal.update({
      where: { id: snapshot.id },
      data: { status },
    })
    return
  }

  if (snapshot.type === "lead") {
    await prisma.lead.update({
      where: { id: snapshot.id },
      data: { status, ...(statusChangedAt ? { statusChangedAt } : {}) },
    })
    return
  }

  if (snapshot.type === "application") {
    await prisma.application.update({
      where: { id: snapshot.id },
      data: { status: status as never, ...(statusChangedAt ? { statusChangedAt } : {}) },
    })
    return
  }

  if (snapshot.type === "visa_application") {
    await prisma.visaApplication.update({
      where: { id: snapshot.id },
      data: { status: status as never },
    })
    return
  }
}

export async function setEntityField(snapshot: WorkflowEntitySnapshot, field: string, value: JsonValue): Promise<void> {
  if (field === "status" && typeof value === "string") {
    await updateEntityStatus(snapshot, value)
    return
  }

  if (snapshot.type === "deal") {
    if (field === "title" && typeof value === "string") {
      await prisma.deal.update({ where: { id: snapshot.id }, data: { title: value } })
      return
    }
    if (field === "priority" && typeof value === "string") {
      await prisma.deal.update({ where: { id: snapshot.id }, data: { priority: value } })
      return
    }
    if (field === "leadSource" && typeof value === "string") {
      await prisma.deal.update({ where: { id: snapshot.id }, data: { leadSource: value } })
      return
    }
    if (field === "utmSource" && typeof value === "string") {
      await prisma.deal.update({ where: { id: snapshot.id }, data: { utmSource: value } })
      return
    }
    if (field === "utmCampaign" && typeof value === "string") {
      await prisma.deal.update({ where: { id: snapshot.id }, data: { utmCampaign: value } })
      return
    }
    throw new Error(`Deal field qo'llab-quvvatlanmaydi: ${field}`)
  }

  if (snapshot.type === "lead") {
    if (field === "title" && typeof value === "string") {
      await prisma.lead.update({ where: { id: snapshot.id }, data: { title: value } })
      return
    }
    if (field === "name" && typeof value === "string") {
      await prisma.lead.update({ where: { id: snapshot.id }, data: { name: value } })
      return
    }
    if (field === "phone" && typeof value === "string") {
      await prisma.lead.update({ where: { id: snapshot.id }, data: { phone: value } })
      return
    }
    if (field === "email" && typeof value === "string") {
      await prisma.lead.update({ where: { id: snapshot.id }, data: { email: value } })
      return
    }
    throw new Error(`Lead field qo'llab-quvvatlanmaydi: ${field}`)
  }
}
