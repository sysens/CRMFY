import { AUTOMATION_CHANNEL_LABELS } from "@/lib/constants"
import { isDefaultLeadStageId } from "@/lib/server/lead-stages"
import { EDUCATION_ONLY_ACTION_TYPES } from "@/lib/server/automations/catalog"
import { LEAD_SUPPORTED_ACTION_TYPES } from "@/lib/server/automations/lead-runner"
import { isWorkspaceModuleEnabled } from "@/lib/server/workspace-settings"
import type { JsonObject, JsonValue } from "@/lib/shared/json"
import type { ActionType, TriggerType } from "@/lib/types/automation"
import {
  countAutomationRules,
  findWorkspaceMemberUserIds,
  findWorkspaceOrgUnitIds,
  findWorkspacePipelineIds,
  findWorkspaceStageIds,
  isLeadPipelineScope,
} from "./automation-rule.repository"

/** Workspace bo'yicha cheklovlar (S29) */
export const MAX_AUTOMATION_RULES_PER_WORKSPACE = 500
export const MAX_ACTIONS_PER_AUTOMATION_RULE = 50

/** Runtime'da ishlov beruvchisi yo'q triggerlar — saqlashda aniq xato qaytariladi (S10). */
const UNSUPPORTED_TRIGGER_TYPES: ReadonlyMap<string, string> = new Map([
  [
    "deal_value_changed",
    "\"Bitim summasi o'zgardi\" triggeri hozircha qo'llab-quvvatlanmaydi (summa o'zgarishi eventi chiqarilmaydi).",
  ],
  ...[
    "document_sender_signed",
    "order_delivery_delivered",
    "crm_form_submitted",
    "customer_meeting_recorded",
    "returning_customer",
    // To'lovni "to'langan" deb belgilaydigan joy yo'q: hodisa faqat test rejimida chiqadi
    "invoice_payment_paid",
    "order_payment_paid",
    "payment_link_paid",
  ].map((type): [string, string] => [
    type,
    "Bu trigger hozircha qo'llab-quvvatlanmaydi. Boshqa trigger bilan yangi qoida yarating.",
  ]),
])

/** Lid runner bajaradigan triggerlar (lead-runner.ts) */
const LEAD_TRIGGER_TYPES: ReadonlySet<string> = new Set(["stage_entry", "lead_status_changed", "lead_created"])

const USER_ID_KEYS = [
  "ownerId",
  "userId",
  "recipientId",
  "senderUserId",
  "assignedUserId",
  "createdByUserId",
  "fromUserId",
  "toUserId",
] as const
const USER_ID_ARRAY_KEYS = ["recipientUserIds", "observerUserIds"] as const
const STAGE_ID_KEYS = ["stageId", "targetStageId"] as const
const PIPELINE_ID_KEYS = ["pipelineId", "targetPipelineId"] as const
const ORG_UNIT_ID_KEYS = ["orgUnitId"] as const

export class AutomationRuleValidationError extends Error {
  readonly status = 400
  constructor(message: string) {
    super(message)
    this.name = "AutomationRuleValidationError"
  }
}

interface ReferenceSets {
  userIds: Set<string>
  stageIds: Set<string>
  pipelineIds: Set<string>
  orgUnitIds: Set<string>
}

function isConcreteId(value: JsonValue | undefined): value is string {
  return typeof value === "string" && value.trim().length > 0 && !value.includes("{{")
}

function collectReferences(config: JsonObject | null | undefined, refs: ReferenceSets) {
  if (!config) return
  for (const key of USER_ID_KEYS) {
    const value = config[key]
    if (isConcreteId(value)) refs.userIds.add(value)
  }
  for (const key of USER_ID_ARRAY_KEYS) {
    const value = config[key]
    if (Array.isArray(value)) {
      for (const item of value) if (isConcreteId(item)) refs.userIds.add(item)
    }
  }
  for (const key of STAGE_ID_KEYS) {
    const value = config[key]
    // Standart lid ustunlari ("NEW", "__lead_stage__:..." ) Stage jadvalida bo'lmasligi mumkin.
    if (isConcreteId(value) && !isDefaultLeadStageId(value)) refs.stageIds.add(value)
  }
  for (const key of PIPELINE_ID_KEYS) {
    const value = config[key]
    if (isConcreteId(value)) refs.pipelineIds.add(value)
  }
  for (const key of ORG_UNIT_ID_KEYS) {
    const value = config[key]
    if (isConcreteId(value)) refs.orgUnitIds.add(value)
  }
}

function missing(expected: Set<string>, found: string[]): string[] {
  const foundIds = new Set(found)
  return [...expected].filter((id) => !foundIds.has(id))
}

/**
 * Trigger va amallar konfiguratsiyasidagi ID'lar shu workspace'ga tegishli ekanini tekshiradi (S25).
 */
export async function assertAutomationReferencesBelongToWorkspace(input: {
  workspaceId: string
  triggerConfigJson?: JsonObject | null
  actions?: Array<{ configJson: JsonObject }>
}): Promise<void> {
  const refs: ReferenceSets = {
    userIds: new Set(),
    stageIds: new Set(),
    pipelineIds: new Set(),
    orgUnitIds: new Set(),
  }
  collectReferences(input.triggerConfigJson ?? null, refs)
  for (const { configJson } of input.actions ?? []) {
    // change_field ID'ni "value" kalitida saqlaydi: { field: "stageId", value: "<id>" }
    const { field, value } = configJson
    collectReferences(field === "stageId" || field === "ownerId" ? { ...configJson, [field]: value ?? null } : configJson, refs)
  }

  const [memberUserIds, stageIds, pipelineIds, orgUnitIds] = await Promise.all([
    findWorkspaceMemberUserIds(input.workspaceId, [...refs.userIds]),
    findWorkspaceStageIds(input.workspaceId, [...refs.stageIds]),
    findWorkspacePipelineIds(input.workspaceId, [...refs.pipelineIds]),
    findWorkspaceOrgUnitIds(input.workspaceId, [...refs.orgUnitIds]),
  ])

  const missingUsers = missing(refs.userIds, memberUserIds)
  if (missingUsers.length > 0) {
    throw new AutomationRuleValidationError(
      `Xodim(lar) kompaniya a'zosi emas: ${missingUsers.join(", ")}`
    )
  }
  const missingStages = missing(refs.stageIds, stageIds)
  if (missingStages.length > 0) {
    throw new AutomationRuleValidationError(`Bosqich topilmadi: ${missingStages.join(", ")}`)
  }
  const missingPipelines = missing(refs.pipelineIds, pipelineIds)
  if (missingPipelines.length > 0) {
    throw new AutomationRuleValidationError(`Voronka topilmadi: ${missingPipelines.join(", ")}`)
  }
  const missingOrgUnits = missing(refs.orgUnitIds, orgUnitIds)
  if (missingOrgUnits.length > 0) {
    throw new AutomationRuleValidationError(`Bo'lim topilmadi: ${missingOrgUnits.join(", ")}`)
  }
}

function readTriggerStageId(triggerConfigJson: JsonObject | null | undefined): string | null {
  const value = triggerConfigJson?.stageId
  return typeof value === "string" && value.length > 0 ? value : null
}

/** Qoida lid (Lead) entity'si uchunmi — lid statusi triggeri yoki standart lid ustuni. */
export function isLeadAutomationRule(input: {
  triggerType: TriggerType | string
  triggerConfigJson?: JsonObject | null
  stageId?: string | null
}): boolean {
  if (input.triggerType === "lead_status_changed") return true
  if (input.triggerType === "stage_entry") {
    const stageId = readTriggerStageId(input.triggerConfigJson) ?? input.stageId ?? null
    return Boolean(stageId && isDefaultLeadStageId(stageId))
  }
  return false
}

/**
 * Tuzilma bo'yicha tekshiruvlar: cheklovlar, qo'llab-quvvatlanmaydigan triggerlar,
 * lid robotlari uchun ruxsat etilgan amallar, sohaga xos amallar (S10, S29, U3).
 */
export async function assertAutomationRuleShape(input: {
  workspaceId: string
  kind?: string | null
  pipelineId?: string | null
  stageId?: string | null
  triggerType: TriggerType | string
  triggerConfigJson?: JsonObject | null
  /** Tahrirlanayotgan qoida: undagi eski trigger va kanal o'zgarmagan bo'lsa, saqlashga to'siq bo'lmaydi */
  existing?: { triggerType: string; triggerConfigJson: JsonObject }
  actions: Array<{ type: ActionType | string }>
}): Promise<void> {
  const unsupported =
    input.triggerType === input.existing?.triggerType ? undefined : UNSUPPORTED_TRIGGER_TYPES.get(input.triggerType)
  if (unsupported) throw new AutomationRuleValidationError(unsupported)

  // Noto'g'ri yozilgan kanal ("telegramm") bilan qoida hech qachon ishga tushmaydi
  const channel = input.triggerConfigJson?.channel
  if (
    typeof channel === "string" &&
    channel !== input.existing?.triggerConfigJson.channel &&
    !Object.hasOwn(AUTOMATION_CHANNEL_LABELS, channel.trim().toLowerCase())
  ) {
    throw new AutomationRuleValidationError(
      `Bunday kanal yo'q: ${channel}. Kanallar: ${Object.values(AUTOMATION_CHANNEL_LABELS).join(", ")}`
    )
  }

  if (input.kind !== "trigger" && input.actions.length === 0) {
    throw new AutomationRuleValidationError("Robotda kamida bitta amal bo'lishi kerak")
  }

  if (input.actions.length > MAX_ACTIONS_PER_AUTOMATION_RULE) {
    throw new AutomationRuleValidationError(
      `Bitta qoidada ko'pi bilan ${MAX_ACTIONS_PER_AUTOMATION_RULE} ta amal bo'lishi mumkin`
    )
  }

  const isLeadScope = await isLeadPipelineScope(
    input.workspaceId,
    [input.stageId, input.triggerConfigJson?.stageId].filter(isConcreteId),
    [input.pipelineId, input.triggerConfigJson?.pipelineId].filter(isConcreteId)
  )
  // Trigger bitimni bosqichga o'tkazadi, qolgan triggerlar esa faqat bitim hodisalarida ishlaydi
  if (isLeadScope && (input.kind === "trigger" || !LEAD_TRIGGER_TYPES.has(input.triggerType))) {
    throw new AutomationRuleValidationError(
      "Lid voronkasida bu trigger ishlamaydi. Bosqichga kirish yoki lid yaratilganda ishlaydigan robotni tanlang"
    )
  }

  if (isLeadScope || (input.kind !== "trigger" && isLeadAutomationRule(input))) {
    const unsupportedForLead = input.actions
      .map((action) => action.type)
      .filter((type) => !LEAD_SUPPORTED_ACTION_TYPES.has(type as ActionType))
    if (unsupportedForLead.length > 0) {
      throw new AutomationRuleValidationError(
        `Lid robotlarida quyidagi amallar qo'llab-quvvatlanmaydi: ${[...new Set(unsupportedForLead)].join(", ")}. ` +
          `Ruxsat etilgan: ${[...LEAD_SUPPORTED_ACTION_TYPES].join(", ")}`
      )
    }
  }

  const educationOnly = input.actions.filter((action) => EDUCATION_ONLY_ACTION_TYPES.has(action.type as ActionType))
  if (educationOnly.length > 0 && !(await isWorkspaceModuleEnabled(input.workspaceId, "education"))) {
    throw new AutomationRuleValidationError(
      "Bu amal faqat \"Ta'lim va xorijda o'qish\" moduli yoqilgan kompaniyalarda ishlaydi"
    )
  }
}

export async function assertAutomationRuleCapacity(workspaceId: string): Promise<void> {
  const count = await countAutomationRules(workspaceId)
  if (count >= MAX_AUTOMATION_RULES_PER_WORKSPACE) {
    throw new AutomationRuleValidationError(
      `Kompaniyada ko'pi bilan ${MAX_AUTOMATION_RULES_PER_WORKSPACE} ta avtomatlashtirish qoidasi bo'lishi mumkin`
    )
  }
}
