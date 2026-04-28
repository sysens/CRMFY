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

export const timeBasedTriggerSchema = z.object({
  stageId: z.string().min(1),
  afterMinutes: z.number().int().positive(),
})

export const callTriggerSchema = z.object({
  pipelineId: z.string().min(1).optional(),
  stageId: z.string().min(1).optional(),
  assignedUserId: z.string().min(1).optional(),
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
  time_based: timeBasedTriggerSchema,
  call_inbound: callTriggerSchema,
  call_outbound: callTriggerSchema,
  call_missed: callTriggerSchema,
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
})

export const sendAdEventActionSchema = z.object({
  eventName: z.string().min(1),
  platform: z.enum(["facebook", "google", "tiktok"]).default("facebook"),
})

export const sendSmsActionSchema = z.object({
  phone: z.string().min(1),
  body: z.string().min(1),
})

export const sendNotificationActionSchema = z.object({
  title: z.string().min(1),
  message: z.string().min(1),
  recipientId: z.string().min(1).optional(),
})

export const addTimelineCommentActionSchema = z.object({
  comment: z.string().min(1),
})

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
  send_ad_event: sendAdEventActionSchema,
  send_sms: sendSmsActionSchema,
  send_notification: sendNotificationActionSchema,
  add_timeline_comment: addTimelineCommentActionSchema,
  wait_delay: waitDelayActionSchema,
}

// ============ TYPES ============

export type StageEntryTriggerConfig = z.infer<typeof stageEntryTriggerSchema>
export type LeadCreatedTriggerConfig = z.infer<typeof leadCreatedTriggerSchema>
export type MessageReceivedTriggerConfig = z.infer<typeof messageReceivedTriggerSchema>
export type FirstMessageReceivedTriggerConfig = z.infer<typeof firstMessageReceivedTriggerSchema>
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
export type SendAdEventActionConfig = z.infer<typeof sendAdEventActionSchema>
export type SendSmsActionConfig = z.infer<typeof sendSmsActionSchema>
export type SendNotificationActionConfig = z.infer<typeof sendNotificationActionSchema>
export type AddTimelineCommentActionConfig = z.infer<typeof addTimelineCommentActionSchema>
export type WaitDelayActionConfig = z.infer<typeof waitDelayActionSchema>
export type LeadStatusChangedTriggerConfig = z.infer<typeof leadStatusChangedTriggerSchema>
export type DealValueChangedTriggerConfig = z.infer<typeof dealValueChangedTriggerSchema>
