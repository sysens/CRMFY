import { Prisma } from "@prisma/client"

import { getWorkspacePhoneCountry } from "@/lib/server/contacts"
import { prisma } from "@/lib/server/db"
import { ensureLeadSource } from "@/lib/server/lead-sources"
import { findLeadColumnId } from "@/lib/server/lead-columns"
import {
  getDefaultLeadStages,
  isConversionLeadStage,
  isValidLeadStage,
  listLeadStages,
  normalizeLeadStageId,
} from "@/lib/server/lead-stages"
import { createNotifications } from "@/lib/server/notifications"
import { DealStatus } from "@/lib/server/services/deal/deal.enums"
import { invalidateDealCaches } from "@/lib/server/services/deal/deal.service"
import { changeDealStatus } from "@/lib/server/services/deal/deal-transition"
import { assignLeadToUser } from "@/lib/server/services/lead-distribution.service"
import { listWorkspaceAdminUserIds } from "@/lib/server/services/lead-sla-monitor.repository"
import { orgStructureService } from "@/lib/server/services/org-structure"
import { taskService } from "@/lib/server/services/task/task.service"
import { getApplicationStatusDates } from "@/lib/shared/application-workflow"
import type { JsonObject, JsonValue } from "@/lib/shared/json"
import { normalizePhoneNumber } from "@/lib/shared/phone"
import { ApplicationStatus, VisaAppStatus, type TaskType } from "@/lib/shared/prisma-enums"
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
  WorkflowPendingRequest,
  WorkflowRecord,
  WorkflowTriggerInput,
  WorkflowUpdateInput,
} from "./workflow.types"
import { describeSubmission, getSetFieldValueError } from "./workflow.validation"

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

type WorkflowExecutionListRow = WorkflowExecutionRow & {
  approvals: Array<
    Pick<WorkflowApprovalRecord, "id" | "title" | "status" | "decisionNote" | "decidedAt" | "decidedByUserId">
  >
  formRequests: Array<
    Pick<WorkflowFormRequestRecord, "id" | "title" | "formSchema" | "submissionJson" | "submittedAt" | "submittedByUserId">
  >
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

function toJsonObject(value: JsonValue | undefined): JsonObject {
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
    // createMany barcha qadamlarga bir xil createdAt beradi — tartib (va boshlang'ich qadam) pozitsiyadan olinadi.
    nodes: row.nodes.map(mapNode).sort((a, b) => a.position.y - b.position.y),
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
    // Tahrirlash bajarilish tartibini o'zgartirmasligi kerak.
    orderBy: { createdAt: "asc" },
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

/** Navbat bitta eventni qayta yuborganda workflow ikkinchi marta ishga tushmasligi uchun: shu event yaratgan execution. */
export async function findExecutionByEvent(params: {
  workspaceId: string
  workflowId: string
  entityId: string
  eventName: string
  timestamp: number
}): Promise<{ id: string; status: string } | null> {
  return prisma.workflowExecution.findFirst({
    where: {
      workspaceId: params.workspaceId,
      workflowId: params.workflowId,
      entityId: params.entityId,
      AND: [
        { triggeredBy: { path: ["eventName"], equals: params.eventName } },
        { triggeredBy: { path: ["timestamp"], equals: params.timestamp } },
      ],
    },
    select: { id: true, status: true },
  })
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

type PendingRequestRow = {
  id: string
  title: string | null
  description: string | null
  targetUserId: string | null
  targetOrgUnitId: string | null
  requestedAt: Date
  targetUser: { name: string | null } | null
  execution: { workflowId: string; entityType: string | null; entityId: string | null; workflow: { name: string } }
  formSchema?: JsonValue
}

/** Bajarilishi to'xtab, javob kutayotgan so'rovlar. `userId` berilsa — faqat unga tegishli bo'lishi mumkin bo'lganlari. */
export async function listPendingRequests(workspaceId: string, userId: string | null): Promise<WorkflowPendingRequest[]> {
  const query = {
    where: {
      workspaceId,
      status: "pending",
      execution: { status: "waiting" },
      ...(userId ? { OR: [{ targetUserId: userId }, { targetOrgUnitId: { not: null } }] } : {}),
    },
    select: {
      id: true,
      title: true,
      description: true,
      targetUserId: true,
      targetOrgUnitId: true,
      requestedAt: true,
      targetUser: { select: { name: true } },
      execution: { select: { workflowId: true, entityType: true, entityId: true, workflow: { select: { name: true } } } },
    },
    orderBy: { requestedAt: "asc" as const },
    // shortcut: eng eski 100 tasi ko'rinadi, navbat bundan uzun bo'lsa sahifalash kerak
    take: 100,
  }
  const [approvals, forms] = (await Promise.all([
    prisma.workflowApproval.findMany(query),
    prisma.workflowFormRequest.findMany({ ...query, select: { ...query.select, formSchema: true } }),
  ])) as [PendingRequestRow[], PendingRequestRow[]]

  const entityTitles = await findEntityTitles(workspaceId, [...approvals, ...forms].map((row) => row.execution))
  const toPending = (kind: WorkflowPendingRequest["kind"]) => (row: PendingRequestRow): WorkflowPendingRequest => ({
    kind,
    id: row.id,
    workflowId: row.execution.workflowId,
    workflowName: row.execution.workflow.name,
    entityType: row.execution.entityType,
    entityId: row.execution.entityId,
    entityTitle: entityTitles.get(row.execution.entityId ?? "") ?? null,
    title: row.title,
    description: row.description,
    targetUserId: row.targetUserId,
    targetOrgUnitId: row.targetOrgUnitId,
    targetUserName: row.targetUser?.name ?? null,
    requestedAt: row.requestedAt,
    formSchema: row.formSchema ?? null,
  })

  return [...approvals.map(toPending("approval")), ...forms.map(toPending("form"))]
}

/** Qaror qabul qiluvchi qaysi yozuv haqida gap ketayotganini bilishi uchun nomlar (ID → nom). */
async function findEntityTitles(
  workspaceId: string,
  refs: Array<{ entityType: string | null; entityId: string | null }>
): Promise<Map<string, string | null>> {
  const where = (entityType: string) => ({
    workspaceId,
    id: { in: refs.flatMap((ref) => (ref.entityType === entityType && ref.entityId ? [ref.entityId] : [])) },
  })
  const contactName = { contact: { select: { name: true } } }
  const [deals, leads, applications, visas, deadlines] = await Promise.all([
    prisma.deal.findMany({ where: where("deal"), select: { id: true, title: true } }),
    prisma.lead.findMany({ where: where("lead"), select: { id: true, name: true, title: true } }),
    prisma.application.findMany({ where: where("application"), select: { id: true, ...contactName } }),
    prisma.visaApplication.findMany({
      where: where("visa_application"),
      select: { id: true, application: { select: contactName } },
    }),
    prisma.applicationDeadline.findMany({ where: where("deadline"), select: { id: true, title: true } }),
  ])

  return new Map<string, string | null>([
    ...deals.map((row): [string, string | null] => [row.id, row.title]),
    ...leads.map((row): [string, string | null] => [row.id, row.name ?? row.title]),
    ...applications.map((row): [string, string | null] => [row.id, row.contact.name]),
    ...visas.map((row): [string, string | null] => [row.id, row.application.contact.name]),
    ...deadlines.map((row): [string, string | null] => [row.id, row.title]),
  ])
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
      approvals: {
        where: { status: { not: "pending" } },
        select: { id: true, title: true, status: true, decisionNote: true, decidedAt: true, decidedByUserId: true },
      },
      formRequests: {
        where: { status: "submitted" },
        select: { id: true, title: true, formSchema: true, submissionJson: true, submittedAt: true, submittedByUserId: true },
      },
    },
    orderBy: { startedAt: "desc" },
    take: 50,
  })) as WorkflowExecutionListRow[]

  const userIds = rows.flatMap((row) => [
    ...row.approvals.map((item) => item.decidedByUserId),
    ...row.formRequests.map((item) => item.submittedByUserId),
  ])
  const [entityTitles, users] = await Promise.all([
    findEntityTitles(filters.workspaceId, rows),
    prisma.user.findMany({
      where: { id: { in: userIds.filter((id): id is string => id !== null) } },
      select: { id: true, name: true, email: true },
    }),
  ])
  const userNames = new Map(users.map((user) => [user.id, user.name ?? user.email]))

  return rows.map((row) => ({
    ...mapExecution(row),
    entityTitle: entityTitles.get(row.entityId ?? "") ?? null,
    answers: [
      ...row.approvals.map((item) => ({
        id: item.id,
        title: item.title,
        decision: item.status,
        text: item.decisionNote,
        userName: userNames.get(item.decidedByUserId ?? "") ?? null,
        answeredAt: item.decidedAt,
      })),
      ...row.formRequests.map((item) => ({
        id: item.id,
        title: item.title,
        decision: null,
        text: describeSubmission(item.formSchema, item.submissionJson),
        userName: userNames.get(item.submittedByUserId ?? "") ?? null,
        answeredAt: item.submittedAt,
      })),
    ].sort((a, b) => Number(a.answeredAt) - Number(b.answeredAt)),
  }))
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

/**
 * Davom ettirish uchun: `triggerPayload` — boshlang'ich event payload'i (`payload.*` shartlari va zanjir chuqurligi),
 * `formSubmission` — shu paytgacha to'ldirilgan formalar javobi (`form.*` shartlari).
 */
export async function findExecutionRecord(
  workspaceId: string,
  executionId: string
): Promise<(WorkflowExecutionRecord & { triggerPayload: JsonObject; formSubmission: JsonObject }) | null> {
  const row = (await prisma.workflowExecution.findFirst({
    where: { id: executionId, workspaceId },
    include: {
      workflow: {
        select: {
          name: true,
        },
      },
      formRequests: {
        where: { status: "submitted" },
        orderBy: { submittedAt: "asc" },
        select: { submissionJson: true },
      },
    },
  })) as
    | (WorkflowExecutionRow & { triggeredBy: JsonValue | null; formRequests: Array<{ submissionJson: JsonValue | null }> })
    | null
  if (!row) return null

  const { payload } = toJsonObject(row.triggeredBy)
  return {
    ...mapExecution(row),
    triggerPayload: toJsonObject(payload),
    formSubmission: Object.assign({}, ...row.formRequests.map((form) => form.submissionJson)) as JsonObject,
  }
}

/** Ariza, viza va muddat uchun mas'ul, bo'lim va mijoz arizaga bog'langan bitimdan olinadi. */
const applicationContextSelect = {
  dealId: true,
  contactId: true,
  contact: { select: { email: true } },
  deal: {
    select: { ownerId: true, branchId: true, orgUnitId: true, pipeline: { select: { departmentId: true } } },
  },
} as const

function getApplicationContext(application: {
  dealId: string | null
  contactId: string
  deal: {
    ownerId: string | null
    branchId: string | null
    orgUnitId: string | null
    pipeline: { departmentId: string | null }
  } | null
}): Omit<WorkflowEntitySnapshot, "type" | "id" | "workspaceId" | "values"> {
  return {
    ownerId: application.deal?.ownerId ?? null,
    branchId: application.deal?.branchId ?? null,
    departmentId: application.deal?.pipeline.departmentId ?? null,
    orgUnitId: application.deal?.orgUnitId ?? null,
    dealId: application.dealId,
    contactId: application.contactId,
  }
}

export async function resolveEntitySnapshot(entityType: string, workspaceId: string, entityId: string): Promise<WorkflowEntitySnapshot | null> {
  if (entityType === "deal") {
    const deal = await prisma.deal.findFirst({
      where: { id: entityId, workspaceId, deletedAt: null },
      include: {
        contact: { select: { email: true } },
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
      orgUnitId: deal.orgUnitId,
      dealId: deal.id,
      values: {
        id: deal.id,
        status: deal.status,
        title: deal.title,
        stageId: deal.stageId,
        pipelineId: deal.pipelineId,
        valueCents: deal.valueCents,
        currency: deal.currency,
        tags: deal.tags,
        priority: deal.priority,
        leadSource: deal.leadSource,
        email: deal.contact?.email ?? null,
      },
    }
  }

  if (entityType === "lead") {
    const lead = await prisma.lead.findFirst({
      where: { id: entityId, workspaceId, deletedAt: null },
      select: {
        id: true,
        workspaceId: true,
        ownerId: true,
        orgUnitId: true,
        leadSourceId: true,
        leadSource: { select: { slug: true } },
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
      orgUnitId: lead.orgUnitId,
      values: {
        id: lead.id,
        status: lead.status,
        title: lead.title,
        firstName: lead.firstName,
        lastName: lead.lastName,
        name: lead.name,
        phone: lead.phone,
        email: lead.email,
        leadSource: lead.leadSource?.slug ?? null,
        leadSourceId: lead.leadSourceId,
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
        ...applicationContextSelect,
      },
    })
    if (!application) return null
    return {
      type: "application",
      id: application.id,
      workspaceId: application.workspaceId,
      ...getApplicationContext(application),
      values: {
        id: application.id,
        status: application.status,
        visaStatus: application.visaStatus,
        email: application.contact.email,
      },
    }
  }

  if (entityType === "visa_application") {
    const visa = await prisma.visaApplication.findFirst({
      where: { id: entityId, workspaceId },
      select: {
        id: true,
        workspaceId: true,
        applicationId: true,
        status: true,
        application: { select: { status: true, ...applicationContextSelect } },
      },
    })
    if (!visa) return null
    return {
      type: "visa_application",
      id: visa.id,
      workspaceId: visa.workspaceId,
      ...getApplicationContext(visa.application),
      values: {
        id: visa.id,
        applicationId: visa.applicationId,
        status: visa.status,
        applicationStatus: visa.application.status,
        email: visa.application.contact.email,
      },
    }
  }

  if (entityType === "deadline") {
    const deadline = await prisma.applicationDeadline.findFirst({
      where: { id: entityId, workspaceId },
      select: {
        id: true,
        workspaceId: true,
        applicationId: true,
        title: true,
        type: true,
        dueDate: true,
        isCompleted: true,
        application: { select: applicationContextSelect },
      },
    })
    if (!deadline) return null
    return {
      type: "deadline",
      id: deadline.id,
      workspaceId: deadline.workspaceId,
      ...getApplicationContext(deadline.application),
      values: {
        id: deadline.id,
        applicationId: deadline.applicationId,
        title: deadline.title,
        type: deadline.type,
        dueDate: deadline.dueDate.toISOString(),
        isCompleted: deadline.isCompleted,
        email: deadline.application.contact.email,
      },
    }
  }

  return null
}

/** Mas'ul aniqlanmagan bo'lsa (egasiz yozuv, masalan sayt formasidan kelgan bitim) xabar workspace adminlariga boradi. */
export async function createWorkflowNotification(input: {
  workspaceId: string
  userId: string | null
  title: string
  body: string
  link?: string | null
  dedupeKey?: string | null
}): Promise<void> {
  const userIds = input.userId ? [input.userId] : await listWorkspaceAdminUserIds(input.workspaceId)
  await createNotifications(userIds.map((userId) => ({ ...input, userId, type: "workflow" })))
}

/** Approval/forma so'rovi haqida xabar (egasiz yozuvdagi so'rovni faqat adminlar hal qila oladi). */
export async function createDecisionNotifications(input: {
  workspaceId: string
  targetUserId: string | null
  title: string
  body: string
  dedupeKey: string
}): Promise<void> {
  const { targetUserId, ...notification } = input
  await createWorkflowNotification({ ...notification, userId: targetUserId, link: "/tasks" })
}

/** Mas'ul yo'q bo'lsa vazifa yoki xat egasiz qolmasligi uchun birinchi workspace admini olinadi. */
export async function resolveResponsibleUserId(workspaceId: string, userId: string | null): Promise<string | null> {
  return userId ?? (await listWorkspaceAdminUserIds(workspaceId))[0] ?? null
}

export async function getUserName(userId: string): Promise<string | null> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true } })
  return user?.name ?? user?.email ?? null
}

/** Lid `stageId` bosqichi turgan voronkaning qaysi ustunida ko'rinadi; standart bosqich uchun null. */
export async function getLeadColumnId(workspaceId: string, status: string, stageId: string): Promise<string | null> {
  const stage = await prisma.stage.findFirst({
    where: { id: stageId, workspaceId, deletedAt: null, pipeline: { entityType: "leads" } },
    select: { pipelineId: true },
  })
  return stage ? findLeadColumnId(await listLeadStages(workspaceId, stage.pipelineId), status) : null
}

export async function getLeadStageName(workspaceId: string, status: string): Promise<string | null> {
  const stage =
    (await prisma.stage.findFirst({ where: { id: status, workspaceId }, select: { name: true } })) ??
    getDefaultLeadStages().find((item) => item.id === normalizeLeadStageId(status))
  return stage?.name ?? null
}

export async function getUserEmail(userId: string): Promise<string | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true },
  })
  return user?.email ?? null
}

export async function createTaskForEntity(
  snapshot: WorkflowEntitySnapshot,
  input: { ownerId: string; type: TaskType; title: string; description?: string; dueAt: Date }
): Promise<void> {
  const { workspaceId } = snapshot
  const task = await taskService.create({
    ...input,
    workspaceId,
    dealId: snapshot.dealId ?? undefined,
    leadId: snapshot.type === "lead" ? snapshot.id : undefined,
    contactId: snapshot.contactId ?? undefined,
  })
  if (task) {
    await taskService.notifyTaskAssignment({ workspaceId, taskId: task.id, title: input.title, userIds: [input.ownerId] })
  }
}

/**
 * Mas'ulni qo'lda almashtirishdagi kabi bo'limi bilan yozadi (ariza, viza va muddat uchun — bog'langan bitimda).
 * Bitim boshqa xodimga o'tgan bo'lsa event uchun ma'lumot qaytaradi; lid eventlarini `assignLeadToUser` o'zi chiqaradi.
 */
export async function updateEntityOwner(
  snapshot: WorkflowEntitySnapshot,
  ownerId: string
): Promise<{ dealId: string; previousOwnerId: string | null } | null> {
  const { workspaceId, dealId } = snapshot
  if (snapshot.type === "lead") {
    if (snapshot.ownerId !== ownerId && !(await assignLeadToUser({ workspaceId, leadId: snapshot.id, userId: ownerId }))) {
      throw new Error("Xodim biriktirilmadi: lid topilmadi")
    }
    return null
  }

  const deal = dealId
    ? await prisma.deal.findFirst({ where: { id: dealId, workspaceId, deletedAt: null }, select: { ownerId: true } })
    : null
  if (!dealId || !deal) {
    throw new Error("Xodim biriktirilmadi: bu yozuvga bitim bog'lanmagan")
  }
  if (deal.ownerId === ownerId) {
    return null
  }

  const member = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId: ownerId } },
    select: { orgUnitId: true },
  })
  const orgUnitId = member?.orgUnitId ?? (await orgStructureService.getWorkspaceRootOrgUnitId(workspaceId))
  await prisma.deal.update({
    where: { id: dealId, workspaceId },
    data: { ownerId, orgUnitId },
  })
  await invalidateDealCaches(workspaceId, [dealId])
  return { dealId, previousOwnerId: deal.ownerId }
}

const WORKFLOW_STATUS_VALUES: Readonly<Record<string, readonly string[]>> = {
  deal: Object.values(DealStatus),
  application: Object.values(ApplicationStatus),
  visa_application: Object.values(VisaAppStatus),
}

/** Lid statusi — standart bosqich yoki lid voronkasidagi bosqich; konvertatsiya bosqichiga bitim yaratmasdan o'tib bo'lmaydi. */
async function isAllowedLeadStatus(workspaceId: string, status: string): Promise<boolean> {
  if (await isConversionLeadStage(workspaceId, status)) {
    return false
  }
  const stage = await prisma.stage.findFirst({
    where: { id: status, workspaceId, deletedAt: null, pipeline: { entityType: "leads" } },
    select: { pipelineId: true },
  })
  return isValidLeadStage(workspaceId, status, { pipelineId: stage?.pipelineId })
}

/** Status ustunlari oddiy matn — boshqa turdagi yozuvning statusi yozilsa, yozuv doska va hisobotlardan yo'qoladi. */
async function assertStatusAllowed(snapshot: WorkflowEntitySnapshot, status: string): Promise<void> {
  const allowed =
    snapshot.type === "lead"
      ? await isAllowedLeadStatus(snapshot.workspaceId, status)
      : (WORKFLOW_STATUS_VALUES[snapshot.type]?.includes(status) ?? false)
  if (!allowed) {
    throw new Error(`"${status}" statusini bu yozuvga qo'yib bo'lmaydi`)
  }
}

export async function updateEntityStatus(snapshot: WorkflowEntitySnapshot, status: string): Promise<void> {
  await assertStatusAllowed(snapshot, status)
  const statusChangedAt = snapshot.values.status === status ? undefined : new Date()

  if (snapshot.type === "deal") {
    await changeDealStatus(snapshot.workspaceId, snapshot.id, status)
    return
  }

  if (snapshot.type === "lead") {
    await prisma.lead.update({
      where: { id: snapshot.id },
      data: { status: normalizeLeadStageId(status) ?? status, ...(statusChangedAt ? { statusChangedAt } : {}) },
    })
    return
  }

  if (snapshot.type === "application") {
    const existing = await prisma.application.findFirst({
      where: { id: snapshot.id, workspaceId: snapshot.workspaceId },
      select: { status: true, submittedAt: true, acceptedAt: true, rejectedAt: true },
    })
    await prisma.application.update({
      where: { id: snapshot.id },
      data: {
        status: status as never,
        ...(statusChangedAt ? { statusChangedAt } : {}),
        ...(existing ? getApplicationStatusDates(existing, status as ApplicationStatus, new Date()) : {}),
      },
    })
    return
  }

  if (snapshot.type === "visa_application") {
    const visa = await prisma.visaApplication.findFirst({
      where: { id: snapshot.id, workspaceId: snapshot.workspaceId },
      select: { submittedAt: true, decisionDate: true },
    })
    const isDecision = status === VisaAppStatus.APPROVED || status === VisaAppStatus.REJECTED
    await prisma.visaApplication.update({
      where: { id: snapshot.id },
      data: {
        status: status as never,
        // Viza oynasida qo'lda o'zgartirilgandagi kabi sana faqat birinchi marta yoziladi.
        ...(status === VisaAppStatus.SUBMITTED && !visa?.submittedAt ? { submittedAt: new Date() } : {}),
        ...(isDecision && !visa?.decisionDate ? { decisionDate: new Date() } : {}),
      },
    })
    return
  }
}

export async function setEntityField(snapshot: WorkflowEntitySnapshot, field: string, value: JsonValue): Promise<void> {
  if (field === "status" && typeof value === "string") {
    await updateEntityStatus(snapshot, value)
    return
  }
  // Eski workflow'da tekshiruvdan oldin saqlangan qiymat ham bazaga tushmasin
  const valueError = getSetFieldValueError(field, value)
  if (valueError) {
    throw new Error(valueError)
  }

  if (snapshot.type === "deal") {
    if (field === "title" && typeof value === "string") {
      await prisma.deal.update({ where: { id: snapshot.id }, data: { title: value } })
      await invalidateDealCaches(snapshot.workspaceId, [snapshot.id])
      return
    }
    if (field === "priority" && typeof value === "string") {
      await prisma.deal.update({ where: { id: snapshot.id }, data: { priority: value } })
      await invalidateDealCaches(snapshot.workspaceId, [snapshot.id])
      return
    }
    if (field === "leadSource" && typeof value === "string") {
      const source = await ensureLeadSource(snapshot.workspaceId, value, value)
      await prisma.deal.update({
        where: { id: snapshot.id },
        data: { leadSource: source.slug, leadSourceId: source.id },
      })
      await invalidateDealCaches(snapshot.workspaceId, [snapshot.id])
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
      const defaultCountry = value.trim() ? await getWorkspacePhoneCountry(snapshot.workspaceId) : null
      await prisma.lead.update({
        where: { id: snapshot.id },
        data: { phone: normalizePhoneNumber(value, { defaultCountry }) },
      })
      return
    }
    if (field === "email" && typeof value === "string") {
      await prisma.lead.update({ where: { id: snapshot.id }, data: { email: value.trim() || null } })
      return
    }
  }

  throw new Error(`Bu yozuvda "${field}" maydonini o'zgartirib bo'lmaydi`)
}
