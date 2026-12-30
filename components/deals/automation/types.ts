import type { ActionType, AutomationCatalogGroupKey, AutomationRuleKind, TriggerType } from "@/lib/types/automation"
import type { JsonObject, JsonValue } from "@/lib/shared/json"

export type { AutomationCatalogGroupKey }

export type AutomationConfigRecord = JsonObject
export type AutomationConfigValue = JsonValue

export interface AutomationStage {
  id: string
  name: string
}

export interface AutomationCatalogGroup {
  key: AutomationCatalogGroupKey
  title: string
  description: string
}

export interface AutomationCatalogItem {
  id: string
  kind: AutomationRuleKind
  groupKey: AutomationCatalogGroupKey
  title: string
  description: string
  triggerType: TriggerType
  actionType?: ActionType
  defaultTriggerConfig: AutomationConfigRecord
  defaultActionConfig?: AutomationConfigRecord
  badge?: string
}

export interface AutomationActionApi {
  id: string
  type: ActionType
  configJson: AutomationConfigRecord
  order: number
}

export interface AutomationRuleApi {
  id: string
  name: string | null
  kind: AutomationRuleKind
  groupKey: AutomationCatalogGroupKey | null
  sortOrder: number
  workspaceId: string
  pipelineId: string | null
  stageId: string | null
  triggerType: TriggerType
  triggerConfigJson: AutomationConfigRecord
  conditionJson: AutomationConfigRecord | null
  runTimingJson: AutomationConfigRecord | null
  enabled: boolean
  createdAt: string
  updatedAt: string
  actions: AutomationActionApi[]
}

export interface AutomationRunStepApi {
  id: string
  actionType: string
  status: string
  order: number
  outputJson: AutomationConfigRecord | null
  error: string | null
}

export interface AutomationRunApi {
  id: string
  ruleId: string | null
  mode: string
  status: string
  entityType: string | null
  entityId: string | null
  startedAt: string
  completedAt: string | null
  error: string | null
  steps: AutomationRunStepApi[]
}

export interface AutomationDraft {
  /** Mavjud qoida tahrirlanayotgan bo'lsa — uning ID'si */
  ruleId?: string
  /** Robot tanlangan bosqich: board yangilansa ham saqlashda o'zgarmaydi */
  stage: AutomationStage
  name: string
  kind: AutomationRuleKind
  groupKey: AutomationCatalogGroupKey
  triggerType: TriggerType
  triggerConfigJson: AutomationConfigRecord
  actionType?: ActionType
  actionConfigJson: AutomationConfigRecord
  enabled: boolean
}
