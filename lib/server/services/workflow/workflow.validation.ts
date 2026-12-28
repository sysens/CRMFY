import type { JsonObject, JsonValue } from "@/lib/shared/json"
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

function validateNodeConfig(type: WorkflowNodeType, config: JsonObject): string | null {
  switch (type) {
    case "send_email":
      return getStringValue(config, "subject") && getStringValue(config, "message")
        ? null
        : "Email node uchun subject va message majburiy"
    case "send_notification":
      return getStringValue(config, "title") && getStringValue(config, "message")
        ? null
        : "Notification node uchun title va message majburiy"
    case "send_telegram":
      return getStringValue(config, "message") ? null : "Telegram node uchun message majburiy"
    case "wait": {
      const minutes = getNumberValue(config, "minutes")
      return minutes !== null && minutes > 0 ? null : "Wait node uchun minutes > 0 bo'lishi kerak"
    }
    case "condition":
      return getStringValue(config, "field") && getStringValue(config, "operator") && getJsonValue(config, "value") !== null
        ? null
        : "Condition node uchun field, operator va value majburiy"
    case "assign_user":
      return getStringValue(config, "userId") || getStringValue(config, "targetType")
        ? null
        : "Assign user node uchun userId yoki targetType majburiy"
    case "update_status":
      return getStringValue(config, "status") ? null : "Update status node uchun status majburiy"
    case "create_task":
      return getStringValue(config, "title") ? null : "Create task node uchun title majburiy"
    case "set_field":
      return getStringValue(config, "field") && getJsonValue(config, "value") !== null
        ? null
        : "Set field node uchun field va value majburiy"
    case "webhook":
      return getStringValue(config, "url") ? null : "Webhook node uchun url majburiy"
    case "approval":
      return getStringValue(config, "title")
        ? null
        : "Approval node uchun title majburiy"
    case "request_form":
      return getStringValue(config, "title") && getJsonValue(config, "formSchema") !== null
        ? null
        : "Request form node uchun title va formSchema majburiy"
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

export function validateWorkflowNodes(nodes: WorkflowNodeInput[], requireComplete: boolean): string | null {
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
    if (node.type !== "condition" && node.nextNodes.length > 1) {
      return "Oddiy node faqat bitta keyingi qadamga ega bo'lishi mumkin"
    }
    if (node.type === "condition" && node.nextNodes.length > 2) {
      return "Condition node ko'pi bilan ikkita keyingi qadamga ega bo'lishi mumkin"
    }

    if (requireComplete) {
      const configError = validateNodeConfig(node.type, node.config)
      if (configError) {
        return configError
      }
    }
  }

  if (hasCycle(nodes)) {
    return "Workflow grafigida cycle bo'lishi mumkin emas"
  }

  return null
}
