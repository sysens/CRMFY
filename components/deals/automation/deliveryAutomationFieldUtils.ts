import type { ActionType, TriggerType } from "@/lib/types/automation"
import type { AutomationConfigRecord } from "./types"

const DELIVERY_ACTIONS = new Set<ActionType>(["get_product_item_information"])
const DELIVERY_TRIGGERS = new Set<TriggerType>(["order_delivery_delivered"])

export function isDeliveryAction(actionType: ActionType | null | undefined): actionType is ActionType {
  return Boolean(actionType && DELIVERY_ACTIONS.has(actionType))
}

export function isDeliveryTrigger(triggerType: TriggerType): boolean {
  return DELIVERY_TRIGGERS.has(triggerType)
}

export function readString(config: AutomationConfigRecord, key: string): string {
  const value = config[key]
  return typeof value === "string" || typeof value === "number" ? String(value) : ""
}

export function readBoolean(config: AutomationConfigRecord, key: string, fallback = false): boolean {
  const value = config[key]
  return typeof value === "boolean" ? value : fallback
}

export function readStringArray(config: AutomationConfigRecord, key: string): string[] {
  const value = config[key]
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === "string")
}

export function parseCommaSeparatedList(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
}
