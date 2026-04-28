export type AutomationRuleKind = "rule" | "trigger"

export type AutomationCatalogGroupKey =
  | "new"
  | "recent"
  | "customer_communication"
  | "employee_alerts"
  | "routing_control"
  | "tasks"
  | "webhook"

export type TriggerType =
  | "stage_entry"
  | "lead_created"
  | "message_received"
  | "first_message_received"
  | "time_based"
  | "call_inbound"
  | "call_outbound"
  | "call_missed"
  | "lead_status_changed"
  | "deal_value_changed"

export type ActionType =
  | "create_task"
  | "add_tag"
  | "remove_tag"
  | "assign_user"
  | "assign_round_robin_online"
  | "change_field"
  | "complete_task"
  | "send_email"
  | "send_webhook"
  | "send_message"
  | "send_ad_event"
  | "send_sms"
  | "send_notification"
  | "add_timeline_comment"
  | "wait_delay"

export type TriggerConfig =
  | { stageId: string }
  | { pipelineId?: string | null; stageId?: string | null }
  | { channel?: string | null; conversationId?: string | null }
  | { stageId: string; afterMinutes: number }
  | { channel?: string | null; conversationId?: string | null; onlyFirst?: boolean }
  | { pipelineId?: string | null; stageId?: string | null; assignedUserId?: string | null }

export type ActionConfig =
  | { type?: string; dueInMinutes?: number; ownerId?: string }
  | { tag: string }
  | { userId: string }
  | { roleName?: string; orgUnitId?: string; requireOnline?: boolean }
  | { field: "ownerId" | "leadSource" | "status" | "stageId" | "valueCents"; value: string | number }
  | { taskId: string }
  | { to?: string; subject?: string; body: string }
  | { url: string; secret?: string }
  | { phone: string; body: string }
  | { title: string; message: string; recipientId?: string }
  | { comment: string }
  | { delayMinutes: number }

export interface AutomationAction {
  id: string
  ruleId: string
  type: ActionType
  configJson: ActionConfig
  order: number
  createdAt: Date
}

export interface AutomationRule {
  id: string
  workspaceId: string
  pipelineId: string | null
  stageId: string | null
  triggerType: TriggerType
  triggerConfigJson: TriggerConfig
  name: string | null
  kind: AutomationRuleKind
  groupKey: AutomationCatalogGroupKey | null
  sortOrder: number
  conditionJson: Record<string, string | number | boolean | null> | null
  runTimingJson: Record<string, string | number | boolean | null> | null
  enabled: boolean
  updatedAt: Date
  createdAt: Date
  actions?: AutomationAction[]
  pipeline?: { id: string; name: string } | null
  stage?: { id: string; name: string } | null
}

export interface CreateAutomationRuleInput {
  pipelineId?: string
  stageId?: string
  triggerType: TriggerType
  triggerConfigJson: TriggerConfig
  enabled?: boolean
  actions?: Array<{
    type: ActionType
    configJson: ActionConfig
    order?: number
  }>
}

export interface UpdateAutomationRuleInput {
  pipelineId?: string | null
  stageId?: string | null
  triggerType?: TriggerType
  triggerConfigJson?: TriggerConfig
  enabled?: boolean
  actions?: Array<{
    id?: string
    type: ActionType
    configJson: ActionConfig
    order?: number
  }>
}
