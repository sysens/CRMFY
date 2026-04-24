import type { JsonObject } from "@/lib/shared/json"
import type { ActionType, TriggerType } from "@/lib/types/automation"

export interface AutomationRuleActionInput {
  type: ActionType
  configJson: JsonObject
  order?: number
}

export interface AutomationRuleCreateInput {
  workspaceId: string
  pipelineId?: string | null
  stageId?: string | null
  triggerType: TriggerType
  triggerConfigJson: JsonObject
  enabled?: boolean
  actions: AutomationRuleActionInput[]
}

export interface AutomationRuleUpdateInput {
  pipelineId?: string | null
  stageId?: string | null
  triggerType?: TriggerType
  triggerConfigJson?: JsonObject
  enabled?: boolean
  actions?: AutomationRuleActionInput[]
}

export interface AutomationRuleListFilters {
  workspaceId: string
  pipelineId?: string
  stageId?: string
  enabled?: boolean
}
