import type { ActionType, TriggerType } from "@/lib/types/automation"
import type { AutomationConfigRecord } from "./types"

const DOCUMENT_ACTIONS = new Set<ActionType>([
  "send_document_for_signature",
  "create_document",
  "update_entity_details",
  "get_entity_details_values",
])

const DOCUMENT_TRIGGERS = new Set<TriggerType>([
  "document_sender_signed",
  "document_recipient_signed",
  "document_all_signed",
  "document_viewed",
  "document_created",
])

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

export function isDocumentAction(actionType: ActionType | null | undefined): actionType is ActionType {
  return actionType ? DOCUMENT_ACTIONS.has(actionType) : false
}

export function isDocumentTrigger(triggerType: TriggerType): boolean {
  return DOCUMENT_TRIGGERS.has(triggerType)
}
