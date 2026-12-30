import type { JsonObject, JsonValue } from "@/lib/shared/json"
import { getDynamicFieldPrefix, getWorkflowFields } from "@/lib/shared/workflow-fields"
import type { WorkflowNodeInput, WorkflowNodeType, WorkflowTriggerType } from "./workflow.types"
import { WORKFLOW_EDUCATION_TRIGGER_TYPES, WORKFLOW_UNSUPPORTED_NODE_TYPES } from "./workflow.types"

export function isEducationTriggerType(type: WorkflowTriggerType | string): boolean {
  return (WORKFLOW_EDUCATION_TRIGGER_TYPES as readonly string[]).includes(type)
}

export function isUnsupportedNodeType(type: WorkflowNodeType | string): boolean {
  return (WORKFLOW_UNSUPPORTED_NODE_TYPES as readonly string[]).includes(type)
}

/**
 * Qo'llab-quvvatlanmaydigan (legacy) node turlarini yangi qo'shishni taqiqlaydi.
 * Mavjud workflow'dagi o'sha ID va turdagi node'lar saqlanib qolishi mumkin
 * (runtime'da ular o'tkazib yuboriladi), shunda eski workflow'larni tahrirlash bloklanmaydi.
 */
export function validateNoNewUnsupportedNodes(
  nodes: WorkflowNodeInput[],
  existingNodes: WorkflowNodeInput[] = []
): string | null {
  const existingLegacyIds = new Set(
    existingNodes.filter((node) => isUnsupportedNodeType(node.type)).map((node) => `${node.type}:${node.id}`)
  )

  for (const node of nodes) {
    if (isUnsupportedNodeType(node.type) && !existingLegacyIds.has(`${node.type}:${node.id}`)) {
      if (node.type === "send_telegram") {
        return "Telegram xabar qadami hozircha qo'llab-quvvatlanmaydi. Uning o'rniga \"Bildirishnoma\" yoki \"Email\" qadamidan foydalaning."
      }
      return `"${node.type}" qadami qo'llab-quvvatlanmaydi`
    }
  }

  return null
}

export interface WorkflowNodeReferences {
  /** userId → shu ID'ni ishlatgan birinchi node ID'si */
  userIds: Map<string, string>
  /** orgUnitId → shu ID'ni ishlatgan birinchi node ID'si */
  orgUnitIds: Map<string, string>
}

/** Node config'laridagi aniq `userId` va `orgUnitId` havolalarini yig'adi (workspace tekshiruvi uchun). */
export function collectWorkflowNodeReferences(nodes: WorkflowNodeInput[]): WorkflowNodeReferences {
  const userIds = new Map<string, string>()
  const orgUnitIds = new Map<string, string>()

  for (const node of nodes) {
    const userId = getStringValue(node.config, "userId")
    if (userId && !userIds.has(userId)) {
      userIds.set(userId, node.id)
    }
    const orgUnitId = getStringValue(node.config, "orgUnitId")
    if (orgUnitId && !orgUnitIds.has(orgUnitId)) {
      orgUnitIds.set(orgUnitId, node.id)
    }
  }

  return { userIds, orgUnitIds }
}

function getStringValue(config: JsonObject, key: string): string | null {
  const value = config[key]
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null
}

function getNumberValue(config: JsonObject, key: string): number | null {
  const value = config[key]
  return typeof value === "number" && Number.isFinite(value) ? value : null
}

function getJsonValue(config: JsonObject, key: string): JsonValue | null {
  return key in config ? config[key] : null
}

function validateTarget(config: JsonObject): string | null {
  return config.targetType === "user" && !getStringValue(config, "userId")
    ? "\"Aniq xodim\" tanlangan qadamda xodim ko'rsatilishi kerak"
    : null
}

/** Noma'lum maydonli shart doim "yo'q" bo'ladi, noma'lum maydonni o'zgartirish esa har safar xato beradi. */
function validateField(type: "condition" | "set_field", config: JsonObject, triggerType: WorkflowTriggerType): string | null {
  const field = getStringValue(config, "field") ?? ""
  const prefix = type === "condition" ? getDynamicFieldPrefix(field) : null
  if (prefix ? field.length > prefix.length : Object.keys(getWorkflowFields(type, triggerType)).includes(field)) {
    return null
  }
  return type === "condition"
    ? `"Shart" qadamidagi "${field}" maydoni bu trigger yozuvida yo'q`
    : `"Maydonni o'zgartirish" qadamida "${field}" maydonini bu trigger yozuvida o'zgartirib bo'lmaydi`
}

function validateNodeConfig(type: WorkflowNodeType, config: JsonObject, triggerType: WorkflowTriggerType): string | null {
  switch (type) {
    case "send_email":
      return getStringValue(config, "subject") && getStringValue(config, "message")
        ? null
        : "\"Email yuborish\" qadamida mavzu va matn to'ldirilishi kerak"
    case "send_notification":
      return getStringValue(config, "title") && getStringValue(config, "message")
        ? validateTarget(config)
        : "\"Bildirishnoma\" qadamida sarlavha va matn to'ldirilishi kerak"
    case "send_telegram":
      return getStringValue(config, "message") ? null : "\"Telegram xabar\" qadamida matn to'ldirilishi kerak"
    case "wait": {
      const minutes = getNumberValue(config, "minutes")
      return minutes !== null && minutes > 0 ? null : "\"Kutish\" qadamida vaqt 0 dan katta bo'lishi kerak"
    }
    case "condition":
      return getStringValue(config, "field") && getStringValue(config, "operator") && getJsonValue(config, "value") !== null
        ? validateField(type, config, triggerType)
        : "\"Shart\" qadamida maydon, taqqoslash va qiymat to'ldirilishi kerak"
    case "assign_user":
      return getStringValue(config, "userId") || getStringValue(config, "targetType")
        ? null
        : "\"Xodimga biriktirish\" qadamida xodim tanlanishi kerak"
    case "update_status":
      return getStringValue(config, "status") ? null : "\"Status o'zgartirish\" qadamida status tanlanishi kerak"
    case "create_task":
      return getStringValue(config, "title") ? validateTarget(config) : "\"Vazifa yaratish\" qadamida sarlavha to'ldirilishi kerak"
    case "set_field":
      return getStringValue(config, "field") && getJsonValue(config, "value") !== null
        ? validateField(type, config, triggerType)
        : "\"Maydonni o'zgartirish\" qadamida maydon va qiymat to'ldirilishi kerak"
    case "webhook":
      return getStringValue(config, "url") ? null : "\"Webhook\" qadamida manzil to'ldirilishi kerak"
    case "approval":
      return getStringValue(config, "title")
        ? validateTarget(config)
        : "\"Tasdiqlash\" qadamida sarlavha to'ldirilishi kerak"
    case "request_form": {
      const formSchema = getJsonValue(config, "formSchema")
      if (!getStringValue(config, "title") || formSchema === null) {
        return "\"Forma so'rash\" qadamida sarlavha va forma sxemasi to'ldirilishi kerak"
      }
      return typeof formSchema === "object" && !Array.isArray(formSchema)
        ? validateTarget(config)
        : "Forma sxemasi JSON obyekt bo'lishi kerak, masalan {\"fields\":[...]}"
    }
    default:
      return null
  }
}

function hasCycle(nodes: WorkflowNodeInput[]): boolean {
  const nodeMap = new Map(nodes.map((node) => [node.id, node]))
  const visiting = new Set<string>()
  const visited = new Set<string>()

  const visit = (nodeId: string): boolean => {
    if (visiting.has(nodeId)) {
      return true
    }
    if (visited.has(nodeId)) {
      return false
    }

    visiting.add(nodeId)
    const node = nodeMap.get(nodeId)
    if (node) {
      for (const nextNodeId of node.nextNodes) {
        if (visit(nextNodeId)) {
          return true
        }
      }
    }
    visiting.delete(nodeId)
    visited.add(nodeId)
    return false
  }

  return nodes.some((node) => visit(node.id))
}

export function validateWorkflowNodes(
  nodes: WorkflowNodeInput[],
  requireComplete: boolean,
  triggerType: WorkflowTriggerType
): string | null {
  if (requireComplete && nodes.length === 0) {
    return "Faol workflow uchun kamida bitta qadam bo'lishi kerak"
  }

  const ids = new Set<string>()
  for (const node of nodes) {
    if (ids.has(node.id)) {
      return "Workflow node IDlari takrorlanmasligi kerak"
    }
    ids.add(node.id)
  }

  for (const node of nodes) {
    if (node.nextNodes.some((nextNodeId) => !ids.has(nextNodeId))) {
      return "Workflow next node ichida mavjud bo'lmagan ID bor"
    }
    if (node.nextNodes.includes(node.id)) {
      return "Workflow node o'ziga o'zi bog'lanishi mumkin emas"
    }
    if (node.type !== "condition" && node.type !== "approval" && node.nextNodes.length > 1) {
      return "Oddiy node faqat bitta keyingi qadamga ega bo'lishi mumkin"
    }
    if (node.nextNodes.length > 2) {
      return "Condition va approval node ko'pi bilan ikkita keyingi qadamga ega bo'lishi mumkin"
    }

    if (requireComplete) {
      if (node.type === "condition" && node.nextNodes.length === 0) {
        return "Shart qadamida kamida bitta tarmoq (\"Ha\" yoki \"Yo'q\") tanlanishi kerak"
      }
      const configError = validateNodeConfig(node.type, node.config, triggerType)
      if (configError) {
        return configError
      }
    }
  }

  if (hasCycle(nodes)) {
    return "Qadamlar aylanib qolgan: tarmoq oldingi qadamga qaytmasligi kerak"
  }

  return null
}
