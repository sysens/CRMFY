export type TriggerType = "stage_entry" | "lead_created" | "message_received" | "time_based" | "lead_status_changed" | "deal_value_changed"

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
  | "wait_delay"

export type TriggerConfig =
  | { stageId: string }
  | { pipelineId?: string | null; stageId?: string | null }
  | { channel?: string | null; conversationId?: string | null }
  | { stageId: string; afterMinutes: number }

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
  enabled: boolean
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
