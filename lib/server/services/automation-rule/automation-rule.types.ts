import type { JsonObject } from "@/lib/shared/json"
import type { ActionType, AutomationCatalogGroupKey, AutomationRuleKind, TriggerType } from "@/lib/types/automation"

export interface AutomationRuleActionInput {
  type: ActionType
  configJson: JsonObject
  order?: number
}

export interface AutomationRuleCreateInput {
  workspaceId: string
  pipelineId?: string | null
  stageId?: string | null
  name?: string | null
  kind?: AutomationRuleKind
  groupKey?: AutomationCatalogGroupKey | null
  sortOrder?: number
  triggerType: TriggerType
  triggerConfigJson: JsonObject
  conditionJson?: JsonObject | null
  runTimingJson?: JsonObject | null
  enabled?: boolean
  actions: AutomationRuleActionInput[]
}

export interface AutomationRuleUpdateInput {
  pipelineId?: string | null
  stageId?: string | null
  name?: string | null
  kind?: AutomationRuleKind
  groupKey?: AutomationCatalogGroupKey | null
  sortOrder?: number
  triggerType?: TriggerType
  triggerConfigJson?: JsonObject
  conditionJson?: JsonObject | null
  runTimingJson?: JsonObject | null
  enabled?: boolean
  actions?: AutomationRuleActionInput[]
}

export interface AutomationRuleListFilters {
  workspaceId: string
  pipelineId?: string
  stageId?: string
  kind?: AutomationRuleKind
  enabled?: boolean
}
