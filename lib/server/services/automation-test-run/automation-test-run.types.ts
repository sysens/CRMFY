import type { JsonObject } from "@/lib/shared/json"

export interface AutomationDryRunInput {
  workspaceId: string
  ruleId: string
  entityType?: string | null
  entityId?: string | null
  inputJson?: JsonObject | null
}

export interface AutomationRunListFilters {
  workspaceId: string
  ruleId?: string
  limit?: number
}
