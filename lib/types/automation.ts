export type AutomationRuleKind = "rule" | "trigger"

export type AutomationCatalogGroupKey =
  | "new"
  | "recent"
  | "customer_communication"
  | "employee_alerts"
  | "employee_monitoring"
  | "documents"
  | "payments"
  | "delivery"
  | "recurring_sales"
  | "workflow_items"
  | "customer_information"
  | "products"
  | "task_management"
  | "data_storage"
  | "workflow_automation"
  | "other"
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
  | "task_status_changed"
  | "document_sender_signed"
  | "document_recipient_signed"
  | "document_all_signed"
  | "document_viewed"
  | "document_created"
  | "invoice_payment_paid"
  | "order_payment_paid"
  | "payment_link_paid"
  | "order_delivery_delivered"
  | "lead_status_changed"
  | "deal_value_changed"
  | "item_field_changed"
  | "responsible_person_changed"
  | "qr_code_used"
  | "resource_reserved"
  | "crm_form_submitted"
  | "customer_meeting_recorded"
  | "returning_customer"

export type ActionType =
  | "create_task"
  | "add_tag"
  | "remove_tag"
  | "assign_user"
  | "assign_round_robin_online"
  | "change_field"
  | "complete_task"
  | "complete_deal_tasks"
  | "schedule_activity"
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
  | "send_document_for_signature"
  | "create_document"
  | "update_entity_details"
  | "get_entity_details_values"
  | "create_payment_link"
  | "process_auto_payment"
  | "get_payment_information"
  | "create_payment_resource"
  | "get_product_item_information"
  | "create_repeat_lead"
  | "copy_deal"
  | "update_crm_item"
  | "change_observers"
  | "change_responsible_person"
  | "change_stage"
  | "change_pipeline"
  | "delete_crm_item"
  | "update_contact"
  | "update_company"
  | "add_customer_to_exceptions"
  | "add_product_item"
  | "copy_or_move_product_items"
  | "delete_product_items"
  | "get_task_information"
  | "create_list_item"
  | "update_list_item"
  | "get_list_item_information"
  | "calculate_math_operation"
  | "update_variable"
  | "create_spa_item"
  | "update_spa_item"
  | "get_spa_item_information"
  | "delete_spa_item"
  | "create_qr_code"
  | "create_crm_item"
  | "get_crm_item_information"
  | "delete_generic_crm_item"
  | "get_employee_information"
  | "reserve_resource"
  | "cancel_reservation"
  | "generate_code"
  | "wait_delay"
  | "validate_application_documents"
  | "send_telegram_to_employee"

export type AutomationRecipientType =
  | "responsible"
  | "responsible_manager"
  | "specific_users"
  | "role"
  | "org_unit"
  | "org_manager"
  | "workspace_admin"
  | "original_lead_operator"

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
  | {
      status: "completed" | "reopened"
      taskType?: "call" | "meet" | "message" | "email" | null
      ownerId?: string | null
      titleContains?: string | null
      onlyAutomationTasks?: boolean
    }
  | {
      templateId?: string | null
      documentId?: string | null
      createdByUserId?: string | null
    }
  | {
      paymentId?: string | null
      paymentLinkId?: string | null
      sourceId?: string | null
      sourceType?: "invoice" | "order" | "payment_link" | "auto_payment" | "resource" | null
      minAmountCents?: number | null
      currency?: string | null
      provider?: string | null
    }
  | {
      deliveryId?: string | null
      sourceId?: string | null
      status?: "created" | "processing" | "shipped" | "in_transit" | "delivered" | "cancelled" | "failed" | null
      provider?: string | null
      deliveryService?: string | null
      trackingNumber?: string | null
    }
  | {
      field: string
      from?: string | number | boolean | null
      to?: string | number | boolean | null
    }
  | {
      fromUserId?: string | null
      toUserId?: string | null
    }
  | {
      qrCodeId?: string | null
      purpose?: string | null
    }
  | {
      reservationId?: string | null
      resourceKey?: string | null
    }
  | {
      formId?: string | null
      source?: string | null
    }
  | {
      meetingId?: string | null
      userId?: string | null
    }
  | {
      contactId?: string | null
      minPreviousDeals?: number | null
    }

export type ActionConfig =
  | {
      type?: "call" | "meet" | "message" | "email"
      dueInMinutes?: number
      ownerId?: string
      title?: string
      description?: string
      reminderInMinutes?: number
    }
  | { tag: string }
  | { userId: string }
  | { roleName?: string; orgUnitId?: string; requireOnline?: boolean }
  | { field: "ownerId" | "leadSource" | "status" | "stageId" | "valueCents"; value: string | number }
  | { taskId: string }
  | {
      taskType?: "call" | "meet" | "message" | "email" | null
      ownerId?: string
      onlyAutomationTasks?: boolean
      pipelineId?: string
      stageId?: string
    }
  | {
      type?: "call" | "meet" | "message" | "email"
      title: string
      description?: string
      dueInMinutes?: number
      reminderInMinutes?: number
      ownerId?: string
    }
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
  | {
      templateId?: string
      templateName?: string
      titleTemplate: string
      fileNameTemplate?: string
      contentTemplate?: string
      createPublicLink?: boolean
      waitForPdf?: boolean
      withSignatureAndStamp?: boolean
      fieldsText?: string
    }
  | {
      templateId?: string
      templateName?: string
      titleTemplate: string
      fileNameTemplate?: string
      contentTemplate?: string
      senderFullName?: string
      recipientName?: string
      recipientPhone?: string
      recipientEmail?: string
      deliveryMethod?: "auto" | "sms" | "email"
      createPublicLink?: boolean
      fieldsText?: string
    }
  | {
      entityType: "contact" | "deal"
      detailsType?: string
      valuesText: string
    }
  | {
      entityType: "contact" | "deal"
      detailsType?: string
      fields?: string[]
      writeToTimeline?: boolean
    }
  | {
      titleTemplate: string
      descriptionTemplate?: string
      amountCents: number
      currency?: string
      sourceType?: "invoice" | "order" | "payment_link"
      sourceId?: string
      productsText?: string
      autoCreatePaymentLink?: boolean
      createPublicLink?: boolean
      expiresInMinutes?: number
    }
  | {
      amountCents: number
      currency?: string
      provider?: string
      paymentMethodToken?: string
      descriptionTemplate?: string
    }
  | {
      sourceType?: "invoice" | "order" | "payment_link" | "auto_payment" | "resource"
      paymentId?: string
      paymentLinkId?: string
      fields?: string[]
      writeToTimeline?: boolean
    }
  | {
      resourceType: "invoice" | "estimate" | "order" | "document"
      titleTemplate: string
      amountCents: number
      currency?: string
      sourceFieldsText?: string
    }
  | {
      fields?: string[]
      includePaymentProducts?: boolean
      includeEducationContext?: boolean
      writeToTimeline?: boolean
    }
  | {
      titleTemplate?: string
      status?: string
      ownerId?: string
      copyContact?: boolean
      copyEducationFields?: boolean
      skipIfCustomerException?: boolean
    }
  | {
      titleTemplate?: string
      targetPipelineId?: string
      targetStageId?: string
      ownerId?: string
      copyContact?: boolean
      copyEducationFields?: boolean
      copyUtm?: boolean
      copyTags?: boolean
      copyPaymentProducts?: boolean
    }
  | { fieldsText: string }
  | { observerUserIds: string[]; mode?: "replace" | "add" | "remove" }
  | { userId: string }
  | { stageId: string }
  | { pipelineId: string; stageId?: string }
  | { mode?: "soft" }
  | { valuesText: string }
  | { valuesText: string; detailsType?: string }
  | { reason?: string }
  | {
      productId?: string
      name: string
      priceCents: number
      quantity?: number
      discountPercent?: number
    }
  | {
      sourceDealId?: string
      targetDealId?: string
      mode?: "copy" | "move"
      createPaymentLinkIfMissing?: boolean
    }
  | { scope?: "latest" | "all" }
  | {
      taskId?: string
      taskReference?: "latest_for_deal" | "by_id"
      fields?: string[]
      writeToTimeline?: boolean
    }
  | {
      listKey: string
      itemKey?: string
      valuesText: string
      detailsType?: string
    }
  | {
      listKey: string
      itemKey: string
      valuesText: string
      detailsType?: string
    }
  | {
      listKey: string
      itemKey?: string
      detailsType?: string
      fields?: string[]
      writeToTimeline?: boolean
    }
  | {
      operation: "add" | "subtract" | "multiply" | "divide"
      left: number
      right: number
      resultKey: string
    }
  | {
      name: string
      value: string | number | boolean
    }
  | {
      spaType: string
      itemKey?: string
      titleTemplate: string
      fieldsText?: string
    }
  | {
      spaType: string
      itemKey: string
      fieldsText: string
    }
  | {
      spaType: string
      itemKey?: string
      fields?: string[]
      writeToTimeline?: boolean
    }
  | {
      spaType: string
      itemKey: string
      mode?: "soft"
    }
  | {
      purpose?: string
      labelTemplate?: string
      codePrefix?: string
    }
  | {
      entityType: "lead" | "deal"
      titleTemplate: string
      fieldsText?: string
      targetPipelineId?: string
      targetStageId?: string
      ownerId?: string
    }
  | {
      entityType?: "deal" | "lead" | "contact"
      entityId?: string
      fields?: string[]
      writeToTimeline?: boolean
    }
  | {
      entityType?: "deal" | "lead" | "contact"
      entityId?: string
      mode?: "soft"
    }
  | {
      userId?: string
      fields?: string[]
      writeToTimeline?: boolean
    }
  | {
      resourceKey: string
      reservationKey?: string
      startsInMinutes?: number
      durationMinutes?: number
      noteTemplate?: string
    }
  | {
      reservationKey?: string
      resourceKey?: string
      reason?: string
    }
  | {
      codePrefix?: string
      length?: number
      alphabet?: "numeric" | "alphanumeric"
      resultKey?: string
    }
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
