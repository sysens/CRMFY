import { z } from "zod"
import { isIP } from "net"
import type { ActionType, TriggerType } from "@/lib/types/automation"

const TASK_TYPES = ["call", "meet", "message", "email"] as const

// ============ TRIGGER SCHEMAS ============

export const stageEntryTriggerSchema = z.object({
  stageId: z.string().min(1),
})

export const leadCreatedTriggerSchema = z.object({
  pipelineId: z.string().min(1).optional(),
  stageId: z.string().min(1).optional(),
})

export const messageReceivedTriggerSchema = z.object({
  channel: z.string().min(1).optional(),
  conversationId: z.string().min(1).optional(),
})

export const firstMessageReceivedTriggerSchema = z.object({
  channel: z.string().min(1).optional(),
  conversationId: z.string().min(1).optional(),
  onlyFirst: z.boolean().default(true),
})

export const customerMessageKeywordTriggerSchema = z.object({
  keywords: z.array(z.string().trim().min(1)).min(1),
  matchMode: z.enum(["any", "all"]).default("any"),
  caseSensitive: z.boolean().default(false),
  channel: z.string().min(1).optional(),
  conversationId: z.string().min(1).optional(),
})

export const timeBasedTriggerSchema = z.object({
  stageId: z.string().min(1),
  afterMinutes: z.number().int().positive(),
})

export const callTriggerSchema = z.object({
  pipelineId: z.string().min(1).optional(),
  stageId: z.string().min(1).optional(),
  assignedUserId: z.string().min(1).optional(),
})

export const feedbackFormSubmittedTriggerSchema = z.object({
  pipelineId: z.string().min(1).optional(),
  stageId: z.string().min(1).optional(),
  assignedUserId: z.string().min(1).optional(),
})

export const chatAcceptedTriggerSchema = z.object({
  conversationId: z.string().min(1).optional(),
  assignedUserId: z.string().min(1).optional(),
})

export const chatAcceptTimeoutTriggerSchema = z.object({
  conversationId: z.string().min(1).optional(),
  assignedUserId: z.string().min(1).optional(),
  afterMinutes: z.number().int().positive().default(15),
})

export const emailActivityTriggerSchema = z.object({
  pipelineId: z.string().min(1).optional(),
  stageId: z.string().min(1).optional(),
  assignedUserId: z.string().min(1).optional(),
  conversationId: z.string().min(1).optional(),
})

export const leadStatusChangedTriggerSchema = z.object({
  fromStatus: z.string().optional(),
  toStatus: z.string().min(1),
})

export const dealValueChangedTriggerSchema = z.object({
  pipelineId: z.string().min(1).optional(),
  minValueCents: z.number().int().min(0).optional(),
})

export const triggerConfigSchemas: Record<TriggerType, z.ZodTypeAny> = {
  stage_entry: stageEntryTriggerSchema,
  lead_created: leadCreatedTriggerSchema,
  message_received: messageReceivedTriggerSchema,
  first_message_received: firstMessageReceivedTriggerSchema,
  customer_message_keyword: customerMessageKeywordTriggerSchema,
  time_based: timeBasedTriggerSchema,
  call_inbound: callTriggerSchema,
  call_outbound: callTriggerSchema,
  call_missed: callTriggerSchema,
  feedback_form_submitted: feedbackFormSubmittedTriggerSchema,
  chat_accepted: chatAcceptedTriggerSchema,
  chat_accept_timeout: chatAcceptTimeoutTriggerSchema,
  email_opened: emailActivityTriggerSchema,
  email_link_clicked: emailActivityTriggerSchema,
  incoming_email: emailActivityTriggerSchema,
  outgoing_email_sent: emailActivityTriggerSchema,
  lead_status_changed: leadStatusChangedTriggerSchema,
  deal_value_changed: dealValueChangedTriggerSchema,
}

// ============ ACTION SCHEMAS ============

export const createTaskActionSchema = z.object({
  type: z.enum(TASK_TYPES).default("call"),
  dueInMinutes: z.number().int().nonnegative().optional(),
  ownerId: z.string().min(1).optional(),
})

export const addTagActionSchema = z.object({
  tag: z.string().min(1),
})

export const removeTagActionSchema = z.object({
  tag: z.string().min(1),
})

export const assignUserActionSchema = z.object({
  userId: z.string().min(1),
})

export const assignRoundRobinOnlineActionSchema = z.object({
  roleName: z.string().trim().min(1).default("Operator"),
  orgUnitId: z.string().min(1).optional(),
  requireOnline: z.boolean().default(true),
})

export const changeFieldActionSchema = z.object({
  field: z.enum(["ownerId", "leadSource", "status", "stageId", "valueCents"]),
  value: z.union([z.string(), z.number()]),
})

export const completeTaskActionSchema = z.object({
  taskId: z.string().min(1),
})

export const sendEmailActionSchema = z.object({
  to: z.union([z.string().email(), z.literal("")]).optional(),
  subject: z.string().optional(),
  body: z.string().min(1),
})

function isPrivateOrRestrictedUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    const hostname = parsed.hostname.toLowerCase()
    
    const blockedHostnames = [
      "localhost", "127.0.0.1", "0.0.0.0", "::1", "[::1]",
      "metadata.google.internal", "metadata.gcp.internal",
      "169.254.169.254",
    ]
    if (blockedHostnames.includes(hostname)) return true
    if (hostname.endsWith(".internal") || hostname.endsWith(".local")) return true

    if (isIP(parsed.hostname)) {
      const ip = parsed.hostname
      if (ip.startsWith("10.") || ip.startsWith("192.168.") || ip.startsWith("127.") || ip.startsWith("0.")) return true
      if (ip.startsWith("172.")) {
        const secondOctet = Number.parseInt(ip.split(".")[1])
        if (secondOctet >= 16 && secondOctet <= 31) return true
      }
      if (ip.startsWith("169.254.") || ip === "255.255.255.255") return true
    }

    return false
  } catch {
    return true
  }
}

export const sendWebhookActionSchema = z.object({
  url: z.string().url().refine((url) => !isPrivateOrRestrictedUrl(url), {
    message: "Invalid or restricted URL (private IPs, localhost, metadata endpoints blocked)"
  }),
  secret: z.string().optional(),
})

export const sendMessageActionSchema = z.object({
  body: z.string().min(1),
  provider: z.enum(["telegram", "whatsapp", "instagram", "facebook", "tiktok"]).optional(),
})

export const sendWhatsappMessageActionSchema = z.object({
  body: z.string().min(1),
  templateName: z.union([z.string().trim().min(1), z.literal("")]).optional(),
  phone: z.union([z.string().trim().min(1), z.literal("")]).optional(),
})

export const makeCallActionSchema = z.object({
  phone: z.union([z.string().trim().min(1), z.literal("")]).optional(),
  script: z.string().trim().optional(),
  dueInMinutes: z.number().int().nonnegative().optional(),
  ownerId: z.string().min(1).optional(),
})

export const sendAdEventActionSchema = z.object({
  eventName: z.string().min(1),
  platform: z.enum(["facebook", "google", "tiktok"]).default("facebook"),
})

export const sendSmsActionSchema = z.object({
  phone: z.string().min(1),
  body: z.string().min(1),
})

export const recipientTypeSchema = z.enum([
  "responsible",
  "specific_users",
  "role",
  "org_unit",
  "org_manager",
])

export const messageImportanceSchema = z.enum(["announcement", "notification", "message"])

const recipientConfigBaseSchema = z.object({
  recipientType: recipientTypeSchema.default("responsible"),
  recipientUserIds: z.array(z.string().trim().min(1)).default([]),
  roleName: z.string().trim().optional(),
  orgUnitId: z.string().trim().optional(),
})

type RecipientValidationInput = z.infer<typeof recipientConfigBaseSchema>

function validateRecipientConfig(config: RecipientValidationInput, ctx: z.RefinementCtx) {
  if (config.recipientType === "specific_users" && config.recipientUserIds.length === 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["recipientUserIds"],
      message: "Kamida bitta xodim tanlanishi kerak",
    })
  }
  if (config.recipientType === "role" && !config.roleName) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["roleName"],
      message: "Rol nomi talab qilinadi",
    })
  }
  if ((config.recipientType === "org_unit" || config.recipientType === "org_manager") && !config.orgUnitId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["orgUnitId"],
      message: "Bo‘lim/tashkiliy birlik talab qilinadi",
    })
  }
}

export const recipientConfigSchema = recipientConfigBaseSchema.superRefine(validateRecipientConfig)

export const sendNotificationActionSchema = recipientConfigBaseSchema.extend({
  title: z.string().min(1),
  message: z.string().min(1),
  recipientId: z.string().min(1).optional(),
}).superRefine((config, ctx) => {
  if (!config.recipientId) {
    validateRecipientConfig(config, ctx)
  }
})

export const addTimelineCommentActionSchema = z.object({
  comment: z.string().min(1),
})

export const createFeedPostActionSchema = recipientConfigBaseSchema.extend({
  title: z.string().trim().min(1),
  body: z.string().trim().min(1),
  importance: messageImportanceSchema.default("notification"),
}).superRefine(validateRecipientConfig)

export const createInternalChatActionSchema = recipientConfigBaseSchema.extend({
  title: z.string().trim().min(1),
  initialMessage: z.string().trim().optional(),
  importance: messageImportanceSchema.default("message"),
}).superRefine(validateRecipientConfig)

export const addInternalChatMembersActionSchema = recipientConfigBaseSchema.extend({
  chatId: z.string().trim().min(1).optional(),
  chatReference: z.enum(["latest_for_deal", "by_id"]).default("latest_for_deal"),
}).superRefine(validateRecipientConfig)

export const sendInternalChatMessageActionSchema = z.object({
  chatId: z.string().trim().min(1).optional(),
  chatReference: z.enum(["latest_for_deal", "by_id"]).default("latest_for_deal"),
  body: z.string().trim().min(1),
  senderUserId: z.string().trim().min(1).optional(),
})

export const sendDirectEmployeeMessageActionSchema = recipientConfigBaseSchema.extend({
  body: z.string().trim().min(1),
  senderUserId: z.string().trim().min(1).optional(),
}).superRefine(validateRecipientConfig)

export const sendEmployeeEmailActionSchema = recipientConfigBaseSchema.extend({
  subject: z.string().trim().min(1),
  body: z.string().trim().min(1),
}).superRefine(validateRecipientConfig)

export const sendEmployeeSmsActionSchema = recipientConfigBaseSchema.extend({
  body: z.string().trim().min(1).max(200),
}).superRefine(validateRecipientConfig)

export const waitDelayActionSchema = z.object({
  delayMinutes: z.number().int().positive(),
})

export const actionConfigSchemas: Record<ActionType, z.ZodTypeAny> = {
  create_task: createTaskActionSchema,
  add_tag: addTagActionSchema,
  remove_tag: removeTagActionSchema,
  assign_user: assignUserActionSchema,
  assign_round_robin_online: assignRoundRobinOnlineActionSchema,
  change_field: changeFieldActionSchema,
  complete_task: completeTaskActionSchema,
  send_email: sendEmailActionSchema,
  send_webhook: sendWebhookActionSchema,
  send_message: sendMessageActionSchema,
  send_whatsapp_message: sendWhatsappMessageActionSchema,
  make_call: makeCallActionSchema,
  send_ad_event: sendAdEventActionSchema,
  send_sms: sendSmsActionSchema,
  send_notification: sendNotificationActionSchema,
  add_timeline_comment: addTimelineCommentActionSchema,
  create_feed_post: createFeedPostActionSchema,
  create_internal_chat: createInternalChatActionSchema,
  add_internal_chat_members: addInternalChatMembersActionSchema,
  send_internal_chat_message: sendInternalChatMessageActionSchema,
  send_direct_employee_message: sendDirectEmployeeMessageActionSchema,
  send_employee_email: sendEmployeeEmailActionSchema,
  send_employee_sms: sendEmployeeSmsActionSchema,
  wait_delay: waitDelayActionSchema,
}

// ============ TYPES ============

export type StageEntryTriggerConfig = z.infer<typeof stageEntryTriggerSchema>
export type LeadCreatedTriggerConfig = z.infer<typeof leadCreatedTriggerSchema>
export type MessageReceivedTriggerConfig = z.infer<typeof messageReceivedTriggerSchema>
export type FirstMessageReceivedTriggerConfig = z.infer<typeof firstMessageReceivedTriggerSchema>
export type CustomerMessageKeywordTriggerConfig = z.infer<typeof customerMessageKeywordTriggerSchema>
export type TimeBasedTriggerConfig = z.infer<typeof timeBasedTriggerSchema>
export type CallTriggerConfig = z.infer<typeof callTriggerSchema>

export type CreateTaskActionConfig = z.infer<typeof createTaskActionSchema>
export type AddTagActionConfig = z.infer<typeof addTagActionSchema>
export type RemoveTagActionConfig = z.infer<typeof removeTagActionSchema>
export type AssignUserActionConfig = z.infer<typeof assignUserActionSchema>
export type AssignRoundRobinOnlineActionConfig = z.infer<typeof assignRoundRobinOnlineActionSchema>
export type ChangeFieldActionConfig = z.infer<typeof changeFieldActionSchema>
export type CompleteTaskActionConfig = z.infer<typeof completeTaskActionSchema>
export type SendEmailActionConfig = z.infer<typeof sendEmailActionSchema>
export type SendWebhookActionConfig = z.infer<typeof sendWebhookActionSchema>
export type SendMessageActionConfig = z.infer<typeof sendMessageActionSchema>
export type SendWhatsappMessageActionConfig = z.infer<typeof sendWhatsappMessageActionSchema>
export type MakeCallActionConfig = z.infer<typeof makeCallActionSchema>
export type SendAdEventActionConfig = z.infer<typeof sendAdEventActionSchema>
export type SendSmsActionConfig = z.infer<typeof sendSmsActionSchema>
export type SendNotificationActionConfig = z.infer<typeof sendNotificationActionSchema>
export type AddTimelineCommentActionConfig = z.infer<typeof addTimelineCommentActionSchema>
export type RecipientConfig = z.infer<typeof recipientConfigSchema>
export type CreateFeedPostActionConfig = z.infer<typeof createFeedPostActionSchema>
export type CreateInternalChatActionConfig = z.infer<typeof createInternalChatActionSchema>
export type AddInternalChatMembersActionConfig = z.infer<typeof addInternalChatMembersActionSchema>
export type SendInternalChatMessageActionConfig = z.infer<typeof sendInternalChatMessageActionSchema>
export type SendDirectEmployeeMessageActionConfig = z.infer<typeof sendDirectEmployeeMessageActionSchema>
export type SendEmployeeEmailActionConfig = z.infer<typeof sendEmployeeEmailActionSchema>
export type SendEmployeeSmsActionConfig = z.infer<typeof sendEmployeeSmsActionSchema>
export type WaitDelayActionConfig = z.infer<typeof waitDelayActionSchema>
export type LeadStatusChangedTriggerConfig = z.infer<typeof leadStatusChangedTriggerSchema>
export type DealValueChangedTriggerConfig = z.infer<typeof dealValueChangedTriggerSchema>
