import type { ActionType, TriggerType } from "@/lib/types/automation"

const DELIVERY_ACTIONS = new Set<ActionType>(["get_product_item_information"])
const DELIVERY_TRIGGERS = new Set<TriggerType>(["order_delivery_delivered"])

export function isDeliveryAction(actionType: ActionType | null | undefined): actionType is ActionType {
  return Boolean(actionType && DELIVERY_ACTIONS.has(actionType))
}

export function isDeliveryTrigger(triggerType: TriggerType): boolean {
  return DELIVERY_TRIGGERS.has(triggerType)
}
