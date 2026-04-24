// Legacy re-export for backward compatibility
// New code should import from "@/lib/server/automations"
export {
  triggerConfigSchemas,
  actionConfigSchemas,
  validateTriggerConfig,
  validateActionConfig,
  handleAutomationsForEvent,
  processTimeBasedAutomation,
  runActionsSequentially,
  processDelayedAutomationJob,
  DELAYED_AUTOMATION_QUEUE,
} from "./automations/index"

export type { TimeBasedAutomationJob, DelayedAutomationJob } from "./automations/types"

export const TIME_BASED_AUTOMATION_QUEUE = "time-based-automation"
