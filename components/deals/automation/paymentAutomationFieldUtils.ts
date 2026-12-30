import type { ActionType, TriggerType } from "@/lib/types/automation"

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
