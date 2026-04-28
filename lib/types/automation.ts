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
  | "customer_message_keyword"
  | "time_based"
  | "call_inbound"
  | "call_outbound"
  | "call_missed"
  | "feedback_form_submitted"
  | "chat_accepted"
  | "chat_accept_timeout"
  | "email_opened"
  | "email_link_clicked"
  | "incoming_email"
  | "outgoing_email_sent"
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
  | "send_whatsapp_message"
  | "make_call"
  | "send_ad_event"
  | "send_sms"
  | "send_notification"
  | "add_timeline_comment"
  | "create_feed_post"
  | "create_internal_chat"
  | "add_internal_chat_members"
  | "send_internal_chat_message"
  | "send_direct_employee_message"
  | "send_employee_email"
  | "send_employee_sms"
  | "wait_delay"

export type AutomationRecipientType =
  | "responsible"
  | "specific_users"
  | "role"
  | "org_unit"
  | "org_manager"

export type AutomationRecipientConfig = {
  recipientType: AutomationRecipientType
  recipientUserIds?: string[]
  roleName?: string
  orgUnitId?: string
}

export type TriggerConfig =
  | { stageId: string }
  | { pipelineId?: string | null; stageId?: string | null }
  | { channel?: string | null; conversationId?: string | null }
  | {
      keywords: string[]
      matchMode?: "any" | "all"
      caseSensitive?: boolean
      channel?: string | null
      conversationId?: string | null
    }
  | { stageId: string; afterMinutes: number }
  | { channel?: string | null; conversationId?: string | null; onlyFirst?: boolean }
  | { pipelineId?: string | null; stageId?: string | null; assignedUserId?: string | null }
  | { conversationId?: string | null; assignedUserId?: string | null; afterMinutes?: number }

export type ActionConfig =
  | { type?: string; dueInMinutes?: number; ownerId?: string }
  | { tag: string }
  | { userId: string }
  | { roleName?: string; orgUnitId?: string; requireOnline?: boolean }
  | { field: "ownerId" | "leadSource" | "status" | "stageId" | "valueCents"; value: string | number }
  | { taskId: string }
  | { to?: string; subject?: string; body: string }
  | { url: string; secret?: string }
  | { body: string; provider?: "telegram" | "whatsapp" | "instagram" | "facebook" | "tiktok" }
  | { body: string; templateName?: string; phone?: string }
  | { phone?: string; script?: string; dueInMinutes?: number; ownerId?: string }
  | { phone: string; body: string }
  | { title: string; message: string; recipientId?: string }
  | { comment: string }
  | (AutomationRecipientConfig & { title: string; body: string; importance?: "announcement" | "notification" | "message" })
  | (AutomationRecipientConfig & { title: string; initialMessage?: string; importance?: "announcement" | "notification" | "message" })
  | (AutomationRecipientConfig & { chatId?: string; chatReference?: "latest_for_deal" | "by_id" })
  | { chatId?: string; chatReference?: "latest_for_deal" | "by_id"; body: string; senderUserId?: string }
  | (AutomationRecipientConfig & { body: string; senderUserId?: string })
  | (AutomationRecipientConfig & { subject: string; body: string })
  | (AutomationRecipientConfig & { body: string })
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
