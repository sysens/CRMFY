import { z } from "zod"
import { isIP } from "net"
import { DEAL_STATUS_LABELS } from "@/lib/constants"
import type { ActionType, TriggerType } from "@/lib/types/automation"

const TASK_TYPES = ["call", "meet", "message", "email"] as const
const TASK_STATUS_VALUES = ["completed", "reopened"] as const
const PAYMENT_SOURCE_TYPES = ["invoice", "order", "payment_link", "auto_payment", "resource"] as const
const PAYMENT_LINK_SOURCE_TYPES = ["invoice", "order", "payment_link"] as const
const PAYMENT_RESOURCE_TYPES = ["invoice", "estimate", "order", "document"] as const
const DELIVERY_STATUS_VALUES = ["created", "processing", "shipped", "in_transit", "delivered", "cancelled", "failed"] as const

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

export const taskStatusChangedTriggerSchema = z.object({
  status: z.enum(TASK_STATUS_VALUES),
  taskType: z.enum(TASK_TYPES).nullable().optional(),
  ownerId: z.string().min(1).optional(),
  titleContains: z.string().trim().min(1).optional(),
  onlyAutomationTasks: z.boolean().default(false),
})

export const leadStatusChangedTriggerSchema = z.object({
  fromStatus: z.string().optional(),
  toStatus: z.string().min(1),
})

export const dealValueChangedTriggerSchema = z.object({
  pipelineId: z.string().min(1).optional(),
  minValueCents: z.number().int().min(0).optional(),
})

export const itemFieldChangedTriggerSchema = z.object({
  field: z.string().trim().min(1),
  from: z.union([z.string(), z.number(), z.boolean(), z.null()]).optional(),
  to: z.union([z.string(), z.number(), z.boolean(), z.null()]).optional(),
})

export const responsiblePersonChangedTriggerSchema = z.object({
  fromUserId: z.union([z.string().trim().min(1), z.null()]).optional(),
  toUserId: z.union([z.string().trim().min(1), z.null()]).optional(),
})

export const qrCodeUsedTriggerSchema = z.object({
  qrCodeId: z.union([z.string().trim().min(1), z.null()]).optional(),
  purpose: z.union([z.string().trim().min(1), z.null()]).optional(),
})

export const resourceReservedTriggerSchema = z.object({
  reservationId: z.union([z.string().trim().min(1), z.null()]).optional(),
  resourceKey: z.union([z.string().trim().min(1), z.null()]).optional(),
})

export const crmFormSubmittedTriggerSchema = z.object({
  formId: z.union([z.string().trim().min(1), z.null()]).optional(),
  source: z.union([z.string().trim().min(1), z.null()]).optional(),
})

export const customerMeetingRecordedTriggerSchema = z.object({
  meetingId: z.union([z.string().trim().min(1), z.null()]).optional(),
  userId: z.union([z.string().trim().min(1), z.null()]).optional(),
})

export const returningCustomerTriggerSchema = z.object({
  contactId: z.union([z.string().trim().min(1), z.null()]).optional(),
  minPreviousDeals: z.number().int().min(1).default(1),
})

export const documentActivityTriggerSchema = z.object({
  templateId: z.string().trim().min(1).optional(),
  documentId: z.string().trim().min(1).optional(),
  createdByUserId: z.string().trim().min(1).optional(),
})

export const paymentActivityTriggerSchema = z.object({
  paymentId: z.string().trim().min(1).optional(),
  paymentLinkId: z.string().trim().min(1).optional(),
  sourceId: z.string().trim().min(1).optional(),
  sourceType: z.enum(PAYMENT_SOURCE_TYPES).optional(),
  minAmountCents: z.number().int().min(0).optional(),
  currency: z.string().trim().min(1).max(8).optional(),
  provider: z.string().trim().min(1).optional(),
})

export const deliveryActivityTriggerSchema = z.object({
  deliveryId: z.string().trim().min(1).optional(),
  sourceId: z.string().trim().min(1).optional(),
  status: z.enum(DELIVERY_STATUS_VALUES).default("delivered"),
  provider: z.string().trim().min(1).optional(),
  deliveryService: z.string().trim().min(1).optional(),
  trackingNumber: z.string().trim().min(1).optional(),
})

export const triggerConfigSchemas: Record<TriggerType, z.ZodType<any>> = {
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
  task_status_changed: taskStatusChangedTriggerSchema,
  document_sender_signed: documentActivityTriggerSchema,
  document_recipient_signed: documentActivityTriggerSchema,
  document_all_signed: documentActivityTriggerSchema,
  document_viewed: documentActivityTriggerSchema,
  document_created: documentActivityTriggerSchema,
  invoice_payment_paid: paymentActivityTriggerSchema,
  order_payment_paid: paymentActivityTriggerSchema,
  payment_link_paid: paymentActivityTriggerSchema,
  order_delivery_delivered: deliveryActivityTriggerSchema,
  lead_status_changed: leadStatusChangedTriggerSchema,
  deal_value_changed: dealValueChangedTriggerSchema,
  item_field_changed: itemFieldChangedTriggerSchema,
  responsible_person_changed: responsiblePersonChangedTriggerSchema,
  qr_code_used: qrCodeUsedTriggerSchema,
  resource_reserved: resourceReservedTriggerSchema,
  crm_form_submitted: crmFormSubmittedTriggerSchema,
  customer_meeting_recorded: customerMeetingRecordedTriggerSchema,
  returning_customer: returningCustomerTriggerSchema,
}

// ============ ACTION SCHEMAS ============

export const createTaskActionSchema = z.object({
  type: z.enum(TASK_TYPES).default("call"),
  dueInMinutes: z.number().int().nonnegative().optional(),
  ownerId: z.string().min(1).optional(),
  title: z.string().trim().min(1).optional(),
  description: z.string().trim().optional(),
  reminderInMinutes: z.number().int().nonnegative().optional(),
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
}).refine(({ field, value }) => (field === "status" ? Object.hasOwn(DEAL_STATUS_LABELS, value) : String(value).trim() !== ""), {
  path: ["value"],
  error: "Maydon qiymati noto'g'ri",
})

export const completeTaskActionSchema = z.object({
  taskId: z.string().min(1),
})

export const completeDealTasksActionSchema = z.object({
  taskType: z.enum(TASK_TYPES).nullable().optional(),
  ownerId: z.string().min(1).optional(),
  onlyAutomationTasks: z.boolean().default(true),
  pipelineId: z.string().min(1).optional(),
  stageId: z.string().min(1).optional(),
})

export const scheduleActivityActionSchema = z.object({
  type: z.enum(TASK_TYPES).default("meet"),
  title: z.string().trim().min(1),
  description: z.string().trim().optional(),
  dueInMinutes: z.number().int().nonnegative().optional(),
  reminderInMinutes: z.number().int().nonnegative().optional(),
  ownerId: z.string().min(1).optional(),
})

export const sendEmailActionSchema = z.object({
  // Token ham bo'lishi mumkin: {{contact.email}}
  to: z.union([z.string().email(), z.literal(""), z.string().trim().regex(/^\{\{[^{}]+\}\}$/)]).optional(),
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
    message: "Bu manzilga so'rov yuborib bo'lmaydi: lokal yoki ichki tarmoq manzillariga ruxsat berilmaydi"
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
  // Bo'sh qoldirilsa mijoz telefoni ({{contact.phone}}) ishlatiladi. Shablon tokenlari qo'llab-quvvatlanadi.
  phone: z.string().trim().max(64).optional(),
  body: z.string().min(1),
})

export const recipientTypeSchema = z.enum([
  "responsible",
  "responsible_manager",
  "specific_users",
  "role",
  "org_unit",
  "org_manager",
  "workspace_admin",        // ROP — Centralized rejimda barcha admin'lar
  "original_lead_operator", // Lead'ni Saralanmaganlar'dan birinchi qabul qilgan operator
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

const optionalTrimmedStringSchema = z.union([z.string().trim().min(1), z.literal("")]).optional()

export const createDocumentActionSchema = z.object({
  templateId: optionalTrimmedStringSchema,
  templateName: optionalTrimmedStringSchema,
  titleTemplate: z.string().trim().min(1),
  fileNameTemplate: optionalTrimmedStringSchema,
  contentTemplate: z.string().trim().optional(),
  createPublicLink: z.boolean().default(false),
  waitForPdf: z.boolean().default(false),
  withSignatureAndStamp: z.boolean().default(false),
  fieldsText: z.string().trim().optional(),
})

export const sendDocumentForSignatureActionSchema = z.object({
  templateId: optionalTrimmedStringSchema,
  templateName: optionalTrimmedStringSchema,
  titleTemplate: z.string().trim().min(1),
  fileNameTemplate: optionalTrimmedStringSchema,
  contentTemplate: z.string().trim().optional(),
  senderFullName: optionalTrimmedStringSchema,
  recipientName: optionalTrimmedStringSchema,
  recipientPhone: optionalTrimmedStringSchema,
  recipientEmail: optionalTrimmedStringSchema,
  deliveryMethod: z.enum(["auto", "sms", "email"]).default("auto"),
  createPublicLink: z.boolean().default(true),
  fieldsText: z.string().trim().optional(),
})

export const updateEntityDetailsActionSchema = z.object({
  entityType: z.enum(["contact", "deal"]).default("contact"),
  detailsType: z.string().trim().min(1).default("primary"),
  valuesText: z.string().trim().min(1),
})

export const getEntityDetailsValuesActionSchema = z.object({
  entityType: z.enum(["contact", "deal"]).default("contact"),
  detailsType: z.string().trim().min(1).default("primary"),
  fields: z.array(z.string().trim().min(1)).default([]),
  writeToTimeline: z.boolean().default(true),
})

/** Bo'sh bo'lsa bitim valyutasi olinadi. */
const paymentCurrencySchema = z.string().trim().max(8).optional()

export const createPaymentLinkActionSchema = z.object({
  titleTemplate: z.string().trim().min(1),
  descriptionTemplate: z.string().trim().optional(),
  amountCents: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  currency: paymentCurrencySchema,
  sourceType: z.enum(PAYMENT_LINK_SOURCE_TYPES).default("order"),
  sourceId: optionalTrimmedStringSchema,
  productsText: z.string().trim().optional(),
  autoCreatePaymentLink: z.boolean().default(true),
  createPublicLink: z.boolean().default(true),
  expiresInMinutes: z.number().int().positive().optional(),
})

export const processAutoPaymentActionSchema = z.object({
  amountCents: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  currency: paymentCurrencySchema,
  provider: optionalTrimmedStringSchema,
  paymentMethodToken: optionalTrimmedStringSchema,
  descriptionTemplate: z.string().trim().optional(),
})

export const getPaymentInformationActionSchema = z.object({
  sourceType: z.enum(PAYMENT_SOURCE_TYPES).optional(),
  paymentId: optionalTrimmedStringSchema,
  paymentLinkId: optionalTrimmedStringSchema,
  fields: z.array(z.string().trim().min(1)).default([]),
  writeToTimeline: z.boolean().default(true),
})

export const createPaymentResourceActionSchema = z.object({
  resourceType: z.enum(PAYMENT_RESOURCE_TYPES).default("invoice"),
  titleTemplate: z.string().trim().min(1),
  amountCents: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  currency: paymentCurrencySchema,
  sourceFieldsText: z.string().trim().optional(),
})

export const getProductItemInformationActionSchema = z.object({
  fields: z.array(z.string().trim().min(1)).default([]),
  includePaymentProducts: z.boolean().default(true),
  includeEducationContext: z.boolean().default(true),
  writeToTimeline: z.boolean().default(true),
})

export const createRepeatLeadActionSchema = z.object({
  titleTemplate: z.string().trim().optional(),
  status: z.string().trim().min(1).default("NEW"),
  ownerId: z.string().trim().min(1).optional(),
  copyContact: z.boolean().default(true),
  copyEducationFields: z.boolean().default(true),
  skipIfCustomerException: z.boolean().default(true),
})

export const copyDealActionSchema = z.object({
  titleTemplate: z.string().trim().optional(),
  targetPipelineId: z.string().trim().min(1).optional(),
  targetStageId: z.string().trim().min(1).optional(),
  ownerId: z.string().trim().min(1).optional(),
  copyContact: z.boolean().default(true),
  copyEducationFields: z.boolean().default(true),
  copyUtm: z.boolean().default(true),
  copyTags: z.boolean().default(true),
  copyPaymentProducts: z.boolean().default(true),
})

export const updateCrmItemActionSchema = z.object({
  fieldsText: z.string().trim().min(1),
})

export const changeObserversActionSchema = z.object({
  observerUserIds: z.array(z.string().trim().min(1)).default([]),
  mode: z.enum(["replace", "add", "remove"]).default("replace"),
})

export const changeResponsiblePersonActionSchema = z.object({
  userId: z.string().trim().min(1),
})

export const changeStageActionSchema = z.object({
  stageId: z.string().trim().min(1),
})

export const changePipelineActionSchema = z.object({
  pipelineId: z.string().trim().min(1),
  stageId: z.string().trim().min(1).optional(),
})

export const deleteCrmItemActionSchema = z.object({
  mode: z.literal("soft").default("soft"),
})

export const updateContactActionSchema = z.object({
  valuesText: z.string().trim().min(1),
})

export const updateCompanyActionSchema = z.object({
  detailsType: z.string().trim().min(1).default("company"),
  valuesText: z.string().trim().min(1),
})

export const addCustomerToExceptionsActionSchema = z.object({
  reason: z.string().trim().optional(),
})

export const addProductItemActionSchema = z.object({
  productId: z.string().trim().min(1).optional(),
  name: z.string().trim().min(1),
  priceCents: z.number().int().min(0),
  quantity: z.number().positive().default(1),
  discountPercent: z.number().min(0).max(100).default(0),
})

export const copyOrMoveProductItemsActionSchema = z.object({
  sourceDealId: z.string().trim().min(1).optional(),
  targetDealId: z.string().trim().min(1).optional(),
  mode: z.enum(["copy", "move"]).default("copy"),
  createPaymentLinkIfMissing: z.boolean().default(true),
})

export const deleteProductItemsActionSchema = z.object({
  scope: z.enum(["latest", "all"]).default("latest"),
})

export const getTaskInformationActionSchema = z.object({
  taskId: z.string().trim().min(1).optional(),
  taskReference: z.enum(["latest_for_deal", "by_id"]).default("latest_for_deal"),
  fields: z.array(z.string().trim().min(1)).default([]),
  writeToTimeline: z.boolean().default(true),
})

export const createListItemActionSchema = z.object({
  listKey: z.string().trim().min(1),
  itemKey: z.string().trim().min(1).optional(),
  detailsType: z.string().trim().min(1).default("default"),
  valuesText: z.string().trim().min(1),
})

export const updateListItemActionSchema = z.object({
  listKey: z.string().trim().min(1),
  itemKey: z.string().trim().min(1),
  detailsType: z.string().trim().min(1).default("default"),
  valuesText: z.string().trim().min(1),
})

export const getListItemInformationActionSchema = z.object({
  listKey: z.string().trim().min(1),
  itemKey: z.string().trim().min(1).optional(),
  detailsType: z.string().trim().min(1).default("default"),
  fields: z.array(z.string().trim().min(1)).default([]),
  writeToTimeline: z.boolean().default(true),
})

/** Son yoki token ({{deal.value}}, {{var.kalit}}) */
const mathOperandSchema = z.union([
  z.number(),
  z.string().trim().regex(/^-?\d+(\.\d+)?$|\{\{.+\}\}/, "Son yoki {{...}} tokeni kiriting"),
])

export const calculateMathOperationActionSchema = z.object({
  operation: z.enum(["add", "subtract", "multiply", "divide"]).default("add"),
  left: mathOperandSchema,
  right: mathOperandSchema,
  resultKey: z.string().trim().min(1).default("result"),
})

export const updateVariableActionSchema = z.object({
  name: z.string().trim().min(1),
  value: z.union([z.string(), z.number(), z.boolean()]),
})

export const createSpaItemActionSchema = z.object({
  spaType: z.string().trim().min(1),
  itemKey: z.string().trim().min(1).optional(),
  titleTemplate: z.string().trim().min(1),
  fieldsText: z.string().trim().optional(),
})

export const updateSpaItemActionSchema = z.object({
  spaType: z.string().trim().min(1),
  itemKey: z.string().trim().min(1),
  fieldsText: z.string().trim().min(1),
})

export const getSpaItemInformationActionSchema = z.object({
  spaType: z.string().trim().min(1),
  itemKey: z.string().trim().min(1).optional(),
  fields: z.array(z.string().trim().min(1)).default([]),
  writeToTimeline: z.boolean().default(true),
})

export const deleteSpaItemActionSchema = z.object({
  spaType: z.string().trim().min(1),
  itemKey: z.string().trim().min(1),
  mode: z.literal("soft").default("soft"),
})

export const createQrCodeActionSchema = z.object({
  purpose: z.string().trim().min(1).default("crm"),
  labelTemplate: z.string().trim().min(1).default("CRM QR {{deal.id}}"),
  codePrefix: z.string().trim().min(1).default("CRM"),
})

export const createCrmItemActionSchema = z.object({
  entityType: z.enum(["lead", "deal"]).default("lead"),
  titleTemplate: z.string().trim().min(1),
  fieldsText: z.string().trim().optional(),
  targetPipelineId: z.string().trim().min(1).optional(),
  targetStageId: z.string().trim().min(1).optional(),
  ownerId: z.string().trim().min(1).optional(),
})

export const getCrmItemInformationActionSchema = z.object({
  entityType: z.enum(["deal", "lead", "contact"]).default("deal"),
  entityId: z.string().trim().min(1).optional(),
  fields: z.array(z.string().trim().min(1)).default([]),
  writeToTimeline: z.boolean().default(true),
})

export const deleteGenericCrmItemActionSchema = z.object({
  entityType: z.enum(["deal", "lead", "contact"]).default("deal"),
  entityId: z.string().trim().min(1).optional(),
  mode: z.literal("soft").default("soft"),
})

export const getEmployeeInformationActionSchema = z.object({
  userId: z.string().trim().min(1).optional(),
  fields: z.array(z.string().trim().min(1)).default([]),
  writeToTimeline: z.boolean().default(true),
})

export const reserveResourceActionSchema = z.object({
  resourceKey: z.string().trim().min(1),
  reservationKey: z.string().trim().min(1).optional(),
  startsInMinutes: z.number().int().min(0).default(0),
  durationMinutes: z.number().int().positive().default(60),
  noteTemplate: z.string().trim().optional(),
})

export const cancelReservationActionSchema = z.object({
  reservationKey: z.string().trim().min(1).optional(),
  resourceKey: z.string().trim().min(1).optional(),
  reason: z.string().trim().optional(),
})

export const generateCodeActionSchema = z.object({
  codePrefix: z.string().trim().optional(),
  length: z.number().int().min(4).max(32).default(8),
  alphabet: z.enum(["numeric", "alphanumeric"]).default("alphanumeric"),
  resultKey: z.string().trim().min(1).default("generatedCode"),
})

export const waitDelayActionSchema = z.object({
  delayMinutes: z.number().int().positive(),
})

/**
 * Talab qilingan hujjatlar mavjudligini tekshiradi va shartlar bajarilsa
 * bitimni boshqa stage'ga ko'chiradi. "Shartnoma qilindi" robotida ishlatamiz.
 */
export const validateApplicationDocumentsActionSchema = z.object({
  /** Talab qilinadigan minimal hujjatlar soni (deal yoki bog'liq lead bo'yicha). */
  minimumDocumentCount: z.number().int().min(0).default(3),
  /** Faqat bu CrmDocumentTemplate ID'lariga tegishli hujjatlar hisoblanadi (bo'sh bo'lsa hammasi). */
  requiredDocumentTemplateIds: z.array(z.string().trim().min(1)).default([]),
  /** Talab qilinadigan hujjat statuslari (boshqa statusdagilar hisoblanmaydi). */
  acceptableDocumentStatuses: z
    .array(z.string().trim().min(1))
    // Mijoz imzolagan hujjat "recipient_signed" bo'ladi: kompaniya tomoni tizimda imzo qo'ymaydi.
    .default(["recipient_signed", "signed", "all_signed", "completed"]),
  /** Mijozdan to'lov (depozit) talab qilinadimi? */
  requireDepositPayment: z.boolean().default(true),
  /** Hujjatlar to'liq bo'lganda ko'chiriladigan stage. */
  targetStageId: z.string().trim().min(1).optional(),
  /** Tekshirgandan keyin yaratiladigan Application status. */
  createApplicationStatus: z.string().trim().optional(),
  /** Yetishmagan bo'lsa, sotuvchiga eslatma yuborilsinmi? */
  notifyResponsibleOnMissing: z.boolean().default(true),
})

/**
 * Mas'ul xodimga (yoki konfigurasiya etilgan boshqasiga) Telegram bot orqali
 * xabar yuboradi. Bot tokeni va User.telegramChatId orqali ishlaydi.
 */
export const sendTelegramToEmployeeActionSchema = recipientConfigBaseSchema.extend({
  message: z.string().min(1),
  title: z.string().trim().optional(),
  /** Telegram chatId user profilida yo'q bo'lsa, in-app notification fallback ham yuborilsinmi? */
  fallbackInAppNotification: z.boolean().default(true),
})

export const actionConfigSchemas: Record<ActionType, z.ZodType<any>> = {
  create_task: createTaskActionSchema,
  add_tag: addTagActionSchema,
  remove_tag: removeTagActionSchema,
  assign_user: assignUserActionSchema,
  assign_round_robin_online: assignRoundRobinOnlineActionSchema,
  change_field: changeFieldActionSchema,
  complete_task: completeTaskActionSchema,
  complete_deal_tasks: completeDealTasksActionSchema,
  schedule_activity: scheduleActivityActionSchema,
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
  send_document_for_signature: sendDocumentForSignatureActionSchema,
  create_document: createDocumentActionSchema,
  update_entity_details: updateEntityDetailsActionSchema,
  get_entity_details_values: getEntityDetailsValuesActionSchema,
  create_payment_link: createPaymentLinkActionSchema,
  process_auto_payment: processAutoPaymentActionSchema,
  get_payment_information: getPaymentInformationActionSchema,
  create_payment_resource: createPaymentResourceActionSchema,
  get_product_item_information: getProductItemInformationActionSchema,
  create_repeat_lead: createRepeatLeadActionSchema,
  copy_deal: copyDealActionSchema,
  update_crm_item: updateCrmItemActionSchema,
  change_observers: changeObserversActionSchema,
  change_responsible_person: changeResponsiblePersonActionSchema,
  change_stage: changeStageActionSchema,
  change_pipeline: changePipelineActionSchema,
  delete_crm_item: deleteCrmItemActionSchema,
  update_contact: updateContactActionSchema,
  update_company: updateCompanyActionSchema,
  add_customer_to_exceptions: addCustomerToExceptionsActionSchema,
  add_product_item: addProductItemActionSchema,
  copy_or_move_product_items: copyOrMoveProductItemsActionSchema,
  delete_product_items: deleteProductItemsActionSchema,
  get_task_information: getTaskInformationActionSchema,
  create_list_item: createListItemActionSchema,
  update_list_item: updateListItemActionSchema,
  get_list_item_information: getListItemInformationActionSchema,
  calculate_math_operation: calculateMathOperationActionSchema,
  update_variable: updateVariableActionSchema,
  create_spa_item: createSpaItemActionSchema,
  update_spa_item: updateSpaItemActionSchema,
  get_spa_item_information: getSpaItemInformationActionSchema,
  delete_spa_item: deleteSpaItemActionSchema,
  create_qr_code: createQrCodeActionSchema,
  create_crm_item: createCrmItemActionSchema,
  get_crm_item_information: getCrmItemInformationActionSchema,
  delete_generic_crm_item: deleteGenericCrmItemActionSchema,
  get_employee_information: getEmployeeInformationActionSchema,
  reserve_resource: reserveResourceActionSchema,
  cancel_reservation: cancelReservationActionSchema,
  generate_code: generateCodeActionSchema,
  wait_delay: waitDelayActionSchema,
  validate_application_documents: validateApplicationDocumentsActionSchema,
  send_telegram_to_employee: sendTelegramToEmployeeActionSchema,
}

// ============ TYPES ============

export type StageEntryTriggerConfig = z.infer<typeof stageEntryTriggerSchema>
export type LeadCreatedTriggerConfig = z.infer<typeof leadCreatedTriggerSchema>
export type MessageReceivedTriggerConfig = z.infer<typeof messageReceivedTriggerSchema>
export type FirstMessageReceivedTriggerConfig = z.infer<typeof firstMessageReceivedTriggerSchema>
export type CustomerMessageKeywordTriggerConfig = z.infer<typeof customerMessageKeywordTriggerSchema>
export type TimeBasedTriggerConfig = z.infer<typeof timeBasedTriggerSchema>
export type CallTriggerConfig = z.infer<typeof callTriggerSchema>
export type TaskStatusChangedTriggerConfig = z.infer<typeof taskStatusChangedTriggerSchema>
export type DocumentActivityTriggerConfig = z.infer<typeof documentActivityTriggerSchema>
export type PaymentActivityTriggerConfig = z.infer<typeof paymentActivityTriggerSchema>
export type DeliveryActivityTriggerConfig = z.infer<typeof deliveryActivityTriggerSchema>

export type CreateTaskActionConfig = z.infer<typeof createTaskActionSchema>
export type AddTagActionConfig = z.infer<typeof addTagActionSchema>
export type RemoveTagActionConfig = z.infer<typeof removeTagActionSchema>
export type AssignUserActionConfig = z.infer<typeof assignUserActionSchema>
export type AssignRoundRobinOnlineActionConfig = z.infer<typeof assignRoundRobinOnlineActionSchema>
export type ChangeFieldActionConfig = z.infer<typeof changeFieldActionSchema>
export type CompleteTaskActionConfig = z.infer<typeof completeTaskActionSchema>
export type CompleteDealTasksActionConfig = z.infer<typeof completeDealTasksActionSchema>
export type ScheduleActivityActionConfig = z.infer<typeof scheduleActivityActionSchema>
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
export type SendDocumentForSignatureActionConfig = z.infer<typeof sendDocumentForSignatureActionSchema>
export type CreateDocumentActionConfig = z.infer<typeof createDocumentActionSchema>
export type UpdateEntityDetailsActionConfig = z.infer<typeof updateEntityDetailsActionSchema>
export type GetEntityDetailsValuesActionConfig = z.infer<typeof getEntityDetailsValuesActionSchema>
export type CreatePaymentLinkActionConfig = z.infer<typeof createPaymentLinkActionSchema>
export type ProcessAutoPaymentActionConfig = z.infer<typeof processAutoPaymentActionSchema>
export type GetPaymentInformationActionConfig = z.infer<typeof getPaymentInformationActionSchema>
export type CreatePaymentResourceActionConfig = z.infer<typeof createPaymentResourceActionSchema>
export type GetProductItemInformationActionConfig = z.infer<typeof getProductItemInformationActionSchema>
export type CreateRepeatLeadActionConfig = z.infer<typeof createRepeatLeadActionSchema>
export type CopyDealActionConfig = z.infer<typeof copyDealActionSchema>
export type UpdateCrmItemActionConfig = z.infer<typeof updateCrmItemActionSchema>
export type ChangeObserversActionConfig = z.infer<typeof changeObserversActionSchema>
export type ChangeResponsiblePersonActionConfig = z.infer<typeof changeResponsiblePersonActionSchema>
export type ChangeStageActionConfig = z.infer<typeof changeStageActionSchema>
export type ChangePipelineActionConfig = z.infer<typeof changePipelineActionSchema>
export type DeleteCrmItemActionConfig = z.infer<typeof deleteCrmItemActionSchema>
export type UpdateContactActionConfig = z.infer<typeof updateContactActionSchema>
export type UpdateCompanyActionConfig = z.infer<typeof updateCompanyActionSchema>
export type AddCustomerToExceptionsActionConfig = z.infer<typeof addCustomerToExceptionsActionSchema>
export type AddProductItemActionConfig = z.infer<typeof addProductItemActionSchema>
export type CopyOrMoveProductItemsActionConfig = z.infer<typeof copyOrMoveProductItemsActionSchema>
export type DeleteProductItemsActionConfig = z.infer<typeof deleteProductItemsActionSchema>
export type WaitDelayActionConfig = z.infer<typeof waitDelayActionSchema>
export type LeadStatusChangedTriggerConfig = z.infer<typeof leadStatusChangedTriggerSchema>
export type DealValueChangedTriggerConfig = z.infer<typeof dealValueChangedTriggerSchema>
export type ItemFieldChangedTriggerConfig = z.infer<typeof itemFieldChangedTriggerSchema>
export type ResponsiblePersonChangedTriggerConfig = z.infer<typeof responsiblePersonChangedTriggerSchema>
export type QrCodeUsedTriggerConfig = z.infer<typeof qrCodeUsedTriggerSchema>
export type ResourceReservedTriggerConfig = z.infer<typeof resourceReservedTriggerSchema>
export type CrmFormSubmittedTriggerConfig = z.infer<typeof crmFormSubmittedTriggerSchema>
export type CustomerMeetingRecordedTriggerConfig = z.infer<typeof customerMeetingRecordedTriggerSchema>
export type ReturningCustomerTriggerConfig = z.infer<typeof returningCustomerTriggerSchema>
export type GetTaskInformationActionConfig = z.infer<typeof getTaskInformationActionSchema>
export type CreateListItemActionConfig = z.infer<typeof createListItemActionSchema>
export type UpdateListItemActionConfig = z.infer<typeof updateListItemActionSchema>
export type GetListItemInformationActionConfig = z.infer<typeof getListItemInformationActionSchema>
export type CalculateMathOperationActionConfig = z.infer<typeof calculateMathOperationActionSchema>
export type UpdateVariableActionConfig = z.infer<typeof updateVariableActionSchema>
export type CreateSpaItemActionConfig = z.infer<typeof createSpaItemActionSchema>
export type UpdateSpaItemActionConfig = z.infer<typeof updateSpaItemActionSchema>
export type GetSpaItemInformationActionConfig = z.infer<typeof getSpaItemInformationActionSchema>
export type DeleteSpaItemActionConfig = z.infer<typeof deleteSpaItemActionSchema>
export type CreateQrCodeActionConfig = z.infer<typeof createQrCodeActionSchema>
export type CreateCrmItemActionConfig = z.infer<typeof createCrmItemActionSchema>
export type GetCrmItemInformationActionConfig = z.infer<typeof getCrmItemInformationActionSchema>
export type DeleteGenericCrmItemActionConfig = z.infer<typeof deleteGenericCrmItemActionSchema>
export type GetEmployeeInformationActionConfig = z.infer<typeof getEmployeeInformationActionSchema>
export type ReserveResourceActionConfig = z.infer<typeof reserveResourceActionSchema>
export type CancelReservationActionConfig = z.infer<typeof cancelReservationActionSchema>
export type GenerateCodeActionConfig = z.infer<typeof generateCodeActionSchema>
