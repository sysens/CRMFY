import type { ActionType, TriggerType } from "@/lib/types/automation"
import type { AutomationConfigRecord } from "./types"

const PAYMENT_ACTIONS = new Set<ActionType>([
  "create_payment_link",
  "process_auto_payment",
  "get_payment_information",
  "create_payment_resource",
])

const PAYMENT_TRIGGERS = new Set<TriggerType>([
  "invoice_payment_paid",
  "order_payment_paid",
  "payment_link_paid",
])

export function isPaymentAction(actionType: ActionType | null | undefined): actionType is ActionType {
  return Boolean(actionType && PAYMENT_ACTIONS.has(actionType))
}

export function isPaymentTrigger(triggerType: TriggerType): boolean {
  return PAYMENT_TRIGGERS.has(triggerType)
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
