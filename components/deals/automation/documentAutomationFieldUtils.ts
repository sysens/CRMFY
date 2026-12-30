import type { ActionType, TriggerType } from "@/lib/types/automation"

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

export function isDocumentAction(actionType: ActionType | null | undefined): actionType is ActionType {
  return actionType ? DOCUMENT_ACTIONS.has(actionType) : false
}

export function isDocumentTrigger(triggerType: TriggerType): boolean {
  return DOCUMENT_TRIGGERS.has(triggerType)
}
