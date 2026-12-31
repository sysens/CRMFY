import { randomUUID } from "crypto"

import { createQueue } from "@/lib/server/queue"
import { runInAutomationChain } from "@/lib/server/automations/chain"
import { escapeHtml, textToEmailHtml } from "@/lib/server/automations/templates"
import type { AppEvent } from "@/lib/server/events"
import { AUTOMATION_MAX_DEPTH, emitEvent, getAutomationDepth } from "@/lib/server/events"
import { sendEmail } from "@/lib/server/email"
import { logger } from "@/lib/server/logger"
import { emitStatusChanged } from "@/lib/server/status-events"
import { enqueueWebhookDelivery, validateWebhookTargetUrl } from "@/lib/server/webhooks"
import { sendWorkspaceEmail } from "@/lib/server/workspace-email"
import { isWorkspaceModuleEnabled } from "@/lib/server/workspace-settings"
import { orgStructureService } from "@/lib/server/services/org-structure"
import { toSearchText } from "@/lib/shared/apostrophes"
import type { JsonObject, JsonValue } from "@/lib/shared/json"
import { TaskType, TimelineEntityType } from "@/lib/shared/prisma-enums"
import { getBranchNodeId, replaceNodeIds } from "@/lib/shared/workflow-graph"
import { WORKSPACE_MODULES } from "@/lib/shared/workspace-modules"
import { WorkflowNodeSkippedError, WorkflowServiceError } from "./workflow.errors"
import * as repository from "./workflow.repository"
import { recordWorkflowChange } from "./workflow.timeline"
import type {
  WorkflowActor,
  WorkflowCreateInput,
  WorkflowExecutionDetails,
  WorkflowExecutionRecord,
  WorkflowNodeInput,
  WorkflowNodeType,
  WorkflowPendingRequest,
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
  findMissingFormField,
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
const EXECUTION_INTERRUPTED_MESSAGE = "Bajarilish kutilmaganda uzilib qoldi: oxirgi qadamni tekshiring"
const WORKFLOW_DISABLED_MESSAGE = "Jarayon o'chirib qo'yilgani uchun davom ettirilmadi"

const DEFAULT_TASK_DUE_MINUTES = 24 * 60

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

/** Builder shart qiymatini doim matn qilib saqlaydi, shuning uchun son maydonlar songa o'girib solishtiriladi. */
function toNumber(value: JsonValue | null): number | null {
  if (typeof value === "string" && value.trim() === "") {
    return null
  }
  const number = typeof value === "string" || typeof value === "number" ? Number(value) : NaN
  return Number.isFinite(number) ? number : null
}

function isEqual(actual: JsonValue | null, expected: JsonValue | null): boolean {
  if (typeof actual === "number") {
    return actual === toNumber(expected)
  }
  // Teglar ro'yxat: "Teng" — shu teg bor degani.
  if (Array.isArray(actual)) {
    return actual.some((item) => isEqual(item, expected))
  }
  // Harf katta-kichikligi va apostrof turi farq qilmaydi: "O‘zbekiston" = "o'zbekiston"
  if (typeof actual === "string" && typeof expected === "string") {
    return toSearchText(actual) === toSearchText(expected)
  }
  return typeof actual === "boolean" ? String(actual) === String(expected) : actual === expected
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
  const actualNumber = toNumber(actual)
  const expectedNumber = toNumber(expected)

  switch (operator) {
    case "not_equals":
      return !isEqual(actual, expected)
    case "contains":
      return typeof actual === "string" && typeof expected === "string"
        ? toSearchText(actual).includes(toSearchText(expected))
        : Array.isArray(actual) && isEqual(actual, expected)
    case "gt":
      return actualNumber !== null && expectedNumber !== null && actualNumber > expectedNumber
    case "lt":
      return actualNumber !== null && expectedNumber !== null && actualNumber < expectedNumber
    case "exists":
      return actual !== null
    case "equals":
    default:
      return isEqual(actual, expected)
  }
}

/** Yangi lid statusi "NEW", doskada esa u voronkaning o'z "Yangi lid" ustunida turadi: shart ustunlarni solishtiradi. */
async function withLeadColumn(snapshot: WorkflowEntitySnapshot, node: WorkflowNodeInput): Promise<WorkflowEntitySnapshot> {
  const { status } = snapshot.values
  const { field, value } = node.config
  if (snapshot.type !== "lead" || field !== "status" || typeof status !== "string" || typeof value !== "string") {
    return snapshot
  }
  const column = await repository.getLeadColumnId(snapshot.workspaceId, status, value)
  return column ? { ...snapshot, values: { ...snapshot.values, status: column } } : snapshot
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
      throw new WorkflowNodeSkippedError("Ko'rsatilgan xodim bu kompaniya a'zosi emas")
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
      `Bu hodisa uchun "${WORKSPACE_MODULES.education.label}" moduli kerak, u esa bu ish maydoni uchun yoqilmagan. Sozlamalar → Modullar va lokalizatsiya bo'limidan yoqing.`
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
      throw new WorkflowServiceError(400, `"${nodeId}" qadamida ko'rsatilgan xodim bu kompaniya a'zosi emas`)
    }
  }
  for (const [orgUnitId, nodeId] of references.orgUnitIds) {
    if (!workspaceOrgUnitIds.has(orgUnitId)) {
      throw new WorkflowServiceError(400, `"${nodeId}" qadamida ko'rsatilgan bo'lim bu kompaniyaga tegishli emas`)
    }
  }
}

/**
 * Qadam ID'si butun baza bo'yicha yagona: mijoz bergan "n-1" kabi ID boshqa workflow'da band bo'lishi mumkin.
 * Shu workflow'da allaqachon bor ID'lar saqlanadi — kutib turgan bajarilishlar ularga bog'langan.
 */
function withServerNodeIds(nodes: WorkflowNodeInput[], existingNodes: WorkflowNodeInput[] = []): WorkflowNodeInput[] {
  const existingIds = new Set(existingNodes.map((node) => node.id))
  return replaceNodeIds(
    nodes,
    new Map(nodes.filter((node) => !existingIds.has(node.id)).map((node) => [node.id, randomUUID()]))
  )
}

/** Ishlamaydigan manzil har bir ishga tushishda jimgina yo'qolmasin: saqlashdayoq rad etiladi. */
function assertWebhookUrls(nodes: WorkflowNodeInput[]): void {
  for (const node of nodes) {
    if (node.type !== "webhook") {
      continue
    }
    const result = validateWebhookTargetUrl(getTrimmedConfigString(node.config, "url") ?? "")
    if (!result.ok) {
      throw new WorkflowServiceError(400, `Webhook qadami: ${result.error}`)
    }
  }
}

async function resolveEmailRecipient(snapshot: WorkflowEntitySnapshot, config: JsonObject): Promise<string> {
  const explicitEmail = getTrimmedConfigString(config, "to")
  if (explicitEmail) {
    return explicitEmail
  }

  const clientEmail = getTrimmedConfigString(snapshot.values, "email")
  if (config.recipient === "client") {
    if (!clientEmail) {
      throw new Error("Email yuborilmadi: mijozning emaili kiritilmagan")
    }
    return clientEmail
  }
  // Qabul qiluvchi tanlanmagan eski qadamlar avvalgidek ishlaydi: lidda mijozga, qolganlarida mas'ulga.
  if (config.recipient !== "owner" && snapshot.type === "lead" && clientEmail) {
    return clientEmail
  }

  const userId = await repository.resolveResponsibleUserId(snapshot.workspaceId, snapshot.ownerId)
  const email = userId ? await repository.getUserEmail(userId) : null
  if (!email) {
    throw new Error("Email yuborilmadi: mas'ul xodimning emaili topilmadi")
  }
  return email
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

/** Bildirishnoma workflow ishlayotgan yozuvni ochadi; viza va muddat ariza oynasi ichida ko'rinadi. */
function getEntityLink(snapshot: WorkflowEntitySnapshot): string | null {
  switch (snapshot.type) {
    case "deal":
      return `/deals?id=${snapshot.id}`
    case "lead":
      return `/leads?id=${snapshot.id}`
    case "application":
      return `/applications?id=${snapshot.id}`
    case "visa_application":
    case "deadline":
      return `/applications?id=${snapshot.values.applicationId}`
    default:
      return null
  }
}

/**
 * Qaror kutayotgan odamga xabar beradi: aks holda so'rov borligini hech kim bilmaydi.
 * Bildirishnoma xatosi allaqachon yaratilgan so'rovni bekor qilmasligi kerak.
 */
async function notifyDecisionRequested(
  workflow: WorkflowRecord,
  execution: WorkflowExecutionRecord,
  node: WorkflowNodeInput,
  targetUserId: string | null,
  title: string
): Promise<void> {
  try {
    await repository.createDecisionNotifications({
      workspaceId: execution.workspaceId,
      targetUserId,
      title,
      body: getTrimmedConfigString(node.config, "description") ?? `"${workflow.name}" jarayoni javobingizni kutmoqda`,
      dedupeKey: `${execution.id}:${node.id}`,
    })
  } catch (error) {
    logger.warn({ err: error, executionId: execution.id, nodeId: node.id }, "[workflow] decision notification failed")
  }
}

/** Workflow o'zgartirgan status haqida event (zanjir chuqurligi +1 — rekursiya himoyasi). */
function emitWorkflowStatusChanged(
  workflowId: string,
  snapshot: WorkflowEntitySnapshot,
  status: string,
  event: AppEvent
): Promise<void> {
  return emitStatusChanged({
    workspaceId: snapshot.workspaceId,
    entity: snapshot.type,
    entityId: snapshot.id,
    fromStatus: typeof snapshot.values.status === "string" ? snapshot.values.status : null,
    toStatus: status,
    actorUserId: null,
    extra: {
      via: "workflow",
      workflowId,
      automationDepth: getAutomationDepth(event) + 1,
      originRuleId: `workflow:${workflowId}`,
    },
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
      await finalizeExecution(execution.id, "Keyingi qadam topilmadi: jarayon o'zgartirilgan bo'lishi mumkin")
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
        const result = evaluateCondition(await withLeadColumn(snapshot, node), runtimeContext, extras, node)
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
        cursor = getBranchNodeId(node, result ? 0 : 1)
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
        const title = getTrimmedConfigString(node.config, "title") ?? "Tasdiq talab qilinadi"
        await repository.createApproval({
          workspaceId: execution.workspaceId,
          executionId: execution.id,
          stepId: step.id,
          targetType: typeof node.config.targetType === "string" ? node.config.targetType : "owner",
          targetUserId: target.userId,
          targetOrgUnitId: target.orgUnitId,
          title,
          description: typeof node.config.description === "string" ? node.config.description : null,
        })
        await repository.updateExecution(execution.id, {
          status: "waiting",
          waitingFor: "approval",
          currentNodeId: node.id,
        })
        await notifyDecisionRequested(workflow, execution, node, target.userId, title)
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
        const title = getTrimmedConfigString(node.config, "title") ?? "Forma talab qilinadi"
        await repository.createFormRequest({
          workspaceId: execution.workspaceId,
          executionId: execution.id,
          stepId: step.id,
          targetType: typeof node.config.targetType === "string" ? node.config.targetType : "owner",
          targetUserId: target.userId,
          targetOrgUnitId: target.orgUnitId,
          title,
          description: typeof node.config.description === "string" ? node.config.description : null,
          formSchema: node.config.formSchema ?? {},
        })
        await repository.updateExecution(execution.id, {
          status: "waiting",
          waitingFor: "form_request",
          currentNodeId: node.id,
        })
        await notifyDecisionRequested(workflow, execution, node, target.userId, title)
        return
      }

      if (node.type === "send_email") {
        const to = await resolveEmailRecipient(snapshot, node.config)
        // Yuborish funksiyalari xato otmaydi — natijasi tekshirilmasa yuborilmagan xat "completed" bo'lib qoladi.
        const letter = {
          to,
          subject: typeof node.config.subject === "string" ? node.config.subject : "Jarayon xabari",
          html: textToEmailHtml(escapeHtml(typeof node.config.message === "string" ? node.config.message : "")),
        }
        // Kompaniya o'z pochtasini ulagan bo'lsa xat undan ketadi, ulamagan bo'lsa tizim pochtasidan.
        const own = await sendWorkspaceEmail({ workspaceId: execution.workspaceId, ...letter })
        const sent = own.success || own.accountId ? own : await sendEmail(letter)
        if (!sent.success) {
          throw new Error(`Email yuborilmadi: ${sent.error}`)
        }
      }

      if (node.type === "send_notification") {
        await repository.createWorkflowNotification({
          workspaceId: execution.workspaceId,
          userId: await resolveTargetUserId(execution.workspaceId, snapshot, node.config),
          title: typeof node.config.title === "string" ? node.config.title : "Jarayon xabari",
          body: typeof node.config.message === "string" ? node.config.message : "",
          link: getEntityLink(snapshot),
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
          throw new Error("Biriktiriladigan xodim topilmadi")
        }
        const reassigned = await repository.updateEntityOwner(snapshot, targetUserId)
        await recordWorkflowChange(workflow.name, snapshot, "ownerId", targetUserId)
        if (reassigned) {
          await emitEvent({
            name: "deal.owner_changed",
            workspaceId: execution.workspaceId,
            entityType: TimelineEntityType.deal,
            entityId: reassigned.dealId,
            payload: {
              dealId: reassigned.dealId,
              fromUserId: reassigned.previousOwnerId,
              toUserId: targetUserId,
              via: "workflow",
              workflowId: workflow.id,
            },
          })
        }
        // Biriktirish yozuvning bo'limi va (taqsimlanmagan lidda) statusini ham o'zgartiradi.
        snapshot = {
          ...((await repository.resolveEntitySnapshot(snapshot.type, snapshot.workspaceId, snapshot.id)) ?? snapshot),
          ownerId: targetUserId,
        }
      }

      if (node.type === "update_status") {
        const status = typeof node.config.status === "string" ? node.config.status : ""
        await repository.updateEntityStatus(snapshot, status)
        await recordWorkflowChange(workflow.name, snapshot, "status", status)
        await emitWorkflowStatusChanged(workflow.id, snapshot, status, runtimeContext.event)
        snapshot = {
          ...snapshot,
          values: {
            ...snapshot.values,
            status,
          },
        }
      }

      if (node.type === "create_task") {
        const ownerId = await repository.resolveResponsibleUserId(
          execution.workspaceId,
          await resolveTargetUserId(execution.workspaceId, snapshot, node.config)
        )
        if (!ownerId) {
          throw new Error("Vazifa uchun xodim topilmadi: yozuvga mas'ul xodim biriktirilganini tekshiring")
        }
        const dueMinutes =
          typeof node.config.dueInMinutes === "number" && node.config.dueInMinutes > 0
            ? node.config.dueInMinutes
            : DEFAULT_TASK_DUE_MINUTES
        await repository.createTaskForEntity(snapshot, {
          ownerId,
          type: Object.values(TaskType).find((type) => type === node.config.taskType) ?? TaskType.call,
          title: typeof node.config.title === "string" ? node.config.title : "Jarayon vazifasi",
          description: getTrimmedConfigString(node.config, "description") ?? undefined,
          dueAt: new Date(Date.now() + dueMinutes * 60_000),
        })
      }

      if (node.type === "set_field") {
        const field = typeof node.config.field === "string" ? node.config.field : ""
        const value = node.config.value ?? null
        await repository.setEntityField(snapshot, field, value)
        if (field === "status" && typeof value === "string") {
          await emitWorkflowStatusChanged(workflow.id, snapshot, value, runtimeContext.event)
        }
        // Bazaga yozilgani kiritilganidan farq qilishi mumkin (manba nomi slug'ga aylanadi) — keyingi shart yozilganini ko'radi.
        const saved =
          (await repository.resolveEntitySnapshot(snapshot.type, snapshot.workspaceId, snapshot.id)) ?? snapshot
        const next = { ...saved, values: { [field]: value, ...saved.values } }
        await recordWorkflowChange(workflow.name, snapshot, field, next.values[field])
        snapshot = next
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
      const message = error instanceof Error ? error.message : "Qadam bajarilmadi"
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

/** Kutilmagan xato (masalan, baza uzilishi) execution'ni abadiy "running" holatida qoldirmasligi kerak. */
async function runFromNode(...args: Parameters<typeof continueFromNode>): Promise<void> {
  const [workflow, execution, { event }] = args
  try {
    // Zanjir konteksti qadamlar chiqargan barcha eventlarga chuqurlik qo'shadi — rekursiya himoyasi.
    await runInAutomationChain({ triggerPayload: event.payload, ruleId: `workflow:${workflow.id}` }, () =>
      continueFromNode(...args)
    )
  } catch (error) {
    logger.error({ err: error, workflowId: workflow.id, executionId: execution.id }, "[workflow] execution interrupted")
    await finalizeExecution(execution.id, EXECUTION_INTERRUPTED_MESSAGE)
  }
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
    const isActive = input.isActive ?? true
    const error =
      validateWorkflowNodes(nodes, isActive, input.trigger.type) ?? validateNoNewUnsupportedNodes(nodes)
    if (error) {
      throw new WorkflowServiceError(400, error)
    }
    if (isActive) {
      assertWebhookUrls(nodes)
    }
    await assertTriggerAllowed(input.workspaceId, input.trigger.type)
    await assertNodeReferencesInWorkspace(input.workspaceId, nodes)
    return repository.createWorkflow({ ...input, nodes: withServerNodeIds(nodes) })
  }

  async update(workspaceId: string, workflowId: string, input: WorkflowUpdateInput): Promise<WorkflowRecord | null> {
    const existing = await repository.findWorkflowById(workspaceId, workflowId)
    if (!existing) {
      return null
    }

    const nodes = input.nodes ?? existing.nodes
    const isActive = input.isActive ?? existing.isActive
    const error =
      validateWorkflowNodes(nodes, isActive, (input.trigger ?? existing.trigger).type) ??
      (input.nodes !== undefined ? validateNoNewUnsupportedNodes(input.nodes, existing.nodes) : null)
    if (error) {
      throw new WorkflowServiceError(400, error)
    }
    if (isActive) {
      assertWebhookUrls(nodes)
    }
    // Trigger o'zgarmagan bo'lsa (eski workflow'ni tahrirlash) bloklamaymiz — runtime'da
    // modul o'chiq bo'lsa ta'lim trigger'lari baribir ishga tushmaydi (handleEvent).
    if (input.trigger !== undefined && input.trigger.type !== existing.trigger.type) {
      await assertTriggerAllowed(workspaceId, input.trigger.type)
    }
    if (input.nodes !== undefined) {
      await assertNodeReferencesInWorkspace(workspaceId, input.nodes)
    }

    return repository.updateWorkflow(workspaceId, workflowId, {
      ...input,
      ...(input.nodes !== undefined ? { nodes: withServerNodeIds(input.nodes, existing.nodes) } : {}),
    })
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

  /** Joriy foydalanuvchi hal qila oladigan, javob kutayotgan approval va formalar. */
  async listPendingForActor(workspaceId: string, actor: WorkflowActor): Promise<WorkflowPendingRequest[]> {
    const requests = await repository.listPendingRequests(workspaceId, actor.isWorkspaceAdmin ? null : actor.userId)
    const decidable: WorkflowPendingRequest[] = []
    for (const request of requests) {
      if (await canActorDecide(workspaceId, request, actor)) {
        decidable.push(request)
      }
    }
    return decidable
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
    const failures: unknown[] = []
    for (const workflow of workflows) {
      const entryNode = getEntryNode(workflow)
      if (!entryNode || !matchesWorkflowTrigger(workflow, snapshot, event)) {
        continue
      }

      try {
        await this.startExecution(workflow, entryNode.id, event, mapped.entityType)
      } catch (error) {
        logger.error({ err: error, workflowId: workflow.id, event: event.name }, "[workflow] start failed")
        failures.push(error)
      }
    }
    // Navbat eventni qayta yuboradi: ishga tushib bo'lgan workflow'lar startExecution'da o'tkazib yuboriladi.
    if (failures.length > 0) {
      throw failures[0]
    }
  }

  private async startExecution(
    workflow: WorkflowRecord,
    entryNodeId: string,
    event: AppEvent,
    entityType: string
  ): Promise<void> {
    if (event.timestamp !== undefined) {
      const existing = await repository.findExecutionByEvent({
        workspaceId: event.workspaceId,
        workflowId: workflow.id,
        entityId: event.entityId,
        eventName: event.name,
        timestamp: event.timestamp,
      })
      if (existing) {
        if (existing.status === "running") {
          await finalizeExecution(existing.id, EXECUTION_INTERRUPTED_MESSAGE)
        }
        return
      }
    }

    // Shu event bo'yicha oldinroq ishlagan workflow yozuvni o'zgartirgan bo'lishi mumkin.
    const snapshot = await repository.resolveEntitySnapshot(entityType, event.workspaceId, event.entityId)
    if (!snapshot) {
      return
    }

    const execution = await repository.createExecution({
      workspaceId: event.workspaceId,
      workflowId: workflow.id,
      entityType: snapshot.type,
      entityId: snapshot.id,
      triggeredBy: {
        eventName: event.name,
        timestamp: event.timestamp ?? null,
        payload: (event.payload ?? {}) as JsonObject,
      },
    })

    await runFromNode(workflow, execution, { event, snapshot }, entryNodeId)
  }

  async processResumeJob(job: WorkflowResumeJob): Promise<void> {
    const execution = await repository.findExecutionRecord(job.workspaceId, job.executionId)
    if (!execution) {
      return
    }
    if (execution.waitingFor !== "wait" || !execution.currentNodeId) {
      // Job qayta urinishda: oldingi urinish davom ettirgan, lekin worker to'xtab qolgani uchun yakunlay olmagan.
      if (execution.status === "running") {
        await finalizeExecution(execution.id, EXECUTION_INTERRUPTED_MESSAGE)
      }
      return
    }

    const workflow = await repository.findWorkflowById(job.workspaceId, execution.workflowId)
    if (!workflow) {
      return
    }

    await repository.updateExecutionStep(job.stepId, {
      status: "completed",
      output: { resumed: true },
      completedAt: new Date(),
    })
    if (!workflow.isActive) {
      await finalizeExecution(execution.id, WORKFLOW_DISABLED_MESSAGE)
      return
    }

    const node = getNodeMap(workflow).get(execution.currentNodeId)
    if (!node) {
      await finalizeExecution(execution.id, "Kutish qadami topilmadi: jarayon o'zgartirilgan bo'lishi mumkin")
      return
    }

    const snapshot = await repository.resolveEntitySnapshot(execution.entityType ?? "", job.workspaceId, execution.entityId ?? "")
    if (!snapshot) {
      await finalizeExecution(execution.id, "Jarayon ishlayotgan yozuv topilmadi: u o'chirilgan bo'lishi mumkin")
      return
    }

    const nextNodeId = node.nextNodes[0] ?? null
    if (!nextNodeId) {
      await finalizeExecution(execution.id)
      return
    }

    await runFromNode(workflow, execution, {
      event: {
        name: "workflow.wait.resumed",
        workspaceId: job.workspaceId,
        entityType: "deal",
        entityId: snapshot.id,
        // Boshlang'ich payload zanjir chuqurligini saqlaydi: aks holda kutishli workflow'lar bir-birini cheksiz ishga tushiradi.
        payload: execution.triggerPayload,
      },
      snapshot,
    }, nextNodeId, { formSubmission: execution.formSubmission })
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
      throw new WorkflowServiceError(404, "Forma so'rovi topilmadi")
    }
    if (!(await canActorDecide(workspaceId, formRequest, actor))) {
      throw new WorkflowServiceError(403, "Bu formani to'ldirishga ruxsatingiz yo'q")
    }
    if (formRequest.status !== "pending") {
      throw new WorkflowServiceError(409, DECISION_ALREADY_RESOLVED_MESSAGE)
    }
    const missingField = findMissingFormField(formRequest.formSchema, submission)
    if (missingField) {
      throw new WorkflowServiceError(400, `"${missingField}" maydonini to'ldiring`)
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
      formSubmission: submission,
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
      throw new WorkflowServiceError(404, "Tasdiqlash so'rovi topilmadi")
    }
    if (!(await canActorDecide(workspaceId, approval, actor))) {
      throw new WorkflowServiceError(403, "Bu so'rov bo'yicha qaror qabul qilishga ruxsatingiz yo'q")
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
      missingBranchError: decision === "approved" ? null : (note || "Tasdiqlash rad etildi"),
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
    formSubmission?: JsonObject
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
    if (!workflow.isActive) {
      await finalizeExecution(execution.id, WORKFLOW_DISABLED_MESSAGE)
      return repository.findExecutionById(workspaceId, executionId)
    }
    const node = getNodeMap(workflow).get(execution.currentNodeId)
    const nextNodeId = node ? getBranchNodeId(node, params.branchIndex) : null
    if (!node || !nextNodeId) {
      await finalizeExecution(execution.id, params.missingBranchError ?? undefined)
      return repository.findExecutionById(workspaceId, executionId)
    }
    const snapshot = await repository.resolveEntitySnapshot(execution.entityType ?? "", workspaceId, execution.entityId ?? "")
    if (!snapshot) {
      await finalizeExecution(execution.id, "Jarayon ishlayotgan yozuv topilmadi: u o'chirilgan bo'lishi mumkin")
      return repository.findExecutionById(workspaceId, executionId)
    }

    await runFromNode(workflow, execution, {
      event: {
        name: params.eventName,
        workspaceId,
        entityType: "deal",
        entityId: snapshot.id,
        payload: { ...execution.triggerPayload, ...params.eventPayload },
      },
      snapshot,
    }, nextNodeId, { formSubmission: { ...execution.formSubmission, ...params.formSubmission } })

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
