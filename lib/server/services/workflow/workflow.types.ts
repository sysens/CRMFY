import type { JsonObject, JsonValue } from "@/lib/shared/json"
import type { AppEvent } from "@/lib/server/events"

export const WORKFLOW_TRIGGER_TYPES = [
  "deal_created",
  "deal_stage_changed",
  "lead_created",
  "application_status_changed",
  "visa_status_changed",
  "deadline_approaching",
] as const

export const WORKFLOW_NODE_TYPES = [
  "send_email",
  "send_notification",
  "send_telegram",
  "wait",
  "condition",
  "assign_user",
  "update_status",
  "create_task",
  "set_field",
  "webhook",
  "approval",
  "request_form",
] as const

/** Faqat "education" moduli yoqilgan workspace'larda ruxsat etiladigan trigger'lar. */
export const WORKFLOW_EDUCATION_TRIGGER_TYPES = [
  "application_status_changed",
  "visa_status_changed",
  "deadline_approaching",
] as const satisfies readonly (typeof WORKFLOW_TRIGGER_TYPES)[number][]

/**
 * Executor'da haqiqiy bajaruvchisi yo'q (legacy) node turlari. Yangi node sifatida
 * qo'shish taqiqlanadi; mavjud workflow'larda runtime'da "skipped" bo'lib o'tkaziladi.
 */
export const WORKFLOW_UNSUPPORTED_NODE_TYPES = [
  "send_telegram",
] as const satisfies readonly (typeof WORKFLOW_NODE_TYPES)[number][]

export const WORKFLOW_EXECUTION_QUEUE = "workflow-executions"

export type WorkflowTriggerType = (typeof WORKFLOW_TRIGGER_TYPES)[number]
export type WorkflowNodeType = (typeof WORKFLOW_NODE_TYPES)[number]

/** Approval / form so'rovi bo'yicha qaror qabul qilayotgan foydalanuvchi. */
export interface WorkflowActor {
  userId: string
  /** Workspace root admin (membership.role === admin) — istalgan approval'ni hal qila oladi */
  isWorkspaceAdmin: boolean
}

export interface WorkflowTriggerInput {
  type: WorkflowTriggerType
  config?: JsonObject
}

export interface WorkflowNodeInput {
  id: string
  type: WorkflowNodeType
  config: JsonObject
  position: { x: number; y: number }
  nextNodes: string[]
}

export interface WorkflowCreateInput {
  workspaceId: string
  name: string
  description?: string | null
  trigger: WorkflowTriggerInput
  nodes?: WorkflowNodeInput[]
  isActive?: boolean
}

export interface WorkflowUpdateInput {
  name?: string
  description?: string | null
  trigger?: WorkflowTriggerInput
  nodes?: WorkflowNodeInput[]
  isActive?: boolean
}

export interface WorkflowRecord {
  id: string
  workspaceId: string
  name: string
  description: string | null
  trigger: WorkflowTriggerInput
  isActive: boolean
  createdAt: Date
  updatedAt: Date
  nodes: WorkflowNodeInput[]
  executionCount?: number
}

export interface WorkflowExecutionRecord {
  id: string
  workspaceId: string
  workflowId: string
  workflowName: string
  status: string
  entityType: string | null
  entityId: string | null
  currentNodeId: string | null
  waitingFor: string | null
  waitUntil: Date | null
  startedAt: Date
  completedAt: Date | null
  error: string | null
  /** Faqat ro'yxatda: qaysi bitim yoki lid ustida ishlagani va so'rovlariga kim nima deb javob bergani */
  entityTitle?: string | null
  answers?: WorkflowExecutionAnswer[]
}

export interface WorkflowExecutionAnswer {
  id: string
  title: string | null
  /** Tasdiqlashda "approved" yoki "rejected", formada null */
  decision: string | null
  text: string | null
  userName: string | null
  answeredAt: Date | null
}

export interface WorkflowExecutionDetails extends WorkflowExecutionRecord {
  steps: WorkflowExecutionStepRecord[]
  approvals: WorkflowApprovalRecord[]
  formRequests: WorkflowFormRequestRecord[]
}

export interface WorkflowExecutionStepRecord {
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

export interface WorkflowApprovalRecord {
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

export interface WorkflowFormRequestRecord {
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

/** Javob kutayotgan approval yoki forma — hal qiluvchiga ko'rsatiladigan ko'rinishda. */
export interface WorkflowPendingRequest {
  kind: "approval" | "form"
  id: string
  workflowId: string
  workflowName: string
  entityType: string | null
  entityId: string | null
  entityTitle: string | null
  title: string | null
  description: string | null
  targetUserId: string | null
  targetOrgUnitId: string | null
  targetUserName: string | null
  requestedAt: Date
  formSchema: JsonValue | null
}

export interface WorkflowExecutionFilters {
  workspaceId: string
  workflowId?: string
  status?: string
}

export interface WorkflowResumeJob {
  workspaceId: string
  executionId: string
  stepId: string
  reason: "wait"
  [key: string]: string
}

export interface WorkflowEntitySnapshot {
  type: string
  id: string
  workspaceId: string
  ownerId: string | null
  branchId: string | null
  departmentId: string | null
  orgUnitId: string | null
  /** Yozuvga bog'langan bitim (bitimning o'zi uchun — uning ID'si): mas'ul va vazifa shu bitimda saqlanadi */
  dealId?: string | null
  contactId?: string | null
  values: Record<string, JsonValue>
}

export interface WorkflowRuntimeContext {
  event: AppEvent
  snapshot: WorkflowEntitySnapshot
}
