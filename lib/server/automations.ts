// Legacy re-export for backward compatibility
// New code should import from "@/lib/server/automations"
export {
  triggerConfigSchemas,
  actionConfigSchemas,
  validateTriggerConfig,
  validateActionConfig,
  handleAutomationsForEvent,
  processTimeBasedAutomation,
} from "./automations/index"

export type { TimeBasedAutomationJob } from "./automations/types"

export const TIME_BASED_AUTOMATION_QUEUE = "time-based-automation"
