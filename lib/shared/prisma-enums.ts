export const Provider = {
  telegram: "telegram",
  whatsapp: "whatsapp",
  instagram: "instagram",
  facebook: "facebook",
  tiktok: "tiktok",
  httpsms: "httpsms",
  amocrm: "amocrm",
  sleekflow: "sleekflow",
  email: "email",
  webhook: "webhook",
  sip: "sip",
  utel: "utel",
} as const

export type Provider = (typeof Provider)[keyof typeof Provider]

export const CallDirection = {
  incoming: "incoming",
  outgoing: "outgoing",
  internal: "internal",
} as const

export type CallDirection = (typeof CallDirection)[keyof typeof CallDirection]

export const CallStatus = {
  ringing: "ringing",
  answered: "answered",
  missed: "missed",
  busy: "busy",
  ended: "ended",
  failed: "failed",
} as const

export type CallStatus = (typeof CallStatus)[keyof typeof CallStatus]

export const Direction = {
  in: "in",
  out: "out",
} as const

export type Direction = (typeof Direction)[keyof typeof Direction]

export const MessageStatus = {
  pending: "pending",
  sent: "sent",
  read: "read",
  failed: "failed",
} as const

export type MessageStatus = (typeof MessageStatus)[keyof typeof MessageStatus]

export const CustomFieldEntityType = {
  contact: "contact",
  deal: "deal",
  lead: "lead",
  university: "university",
} as const

export type CustomFieldEntityType = (typeof CustomFieldEntityType)[keyof typeof CustomFieldEntityType]

export const TimelineEntityType = {
  deal: "deal",
  contact: "contact",
  task: "task",
  conversation: "conversation",
  lead: "lead",
} as const

export type TimelineEntityType = (typeof TimelineEntityType)[keyof typeof TimelineEntityType]

export const TaskType = {
  call: "call",
  meet: "meet",
  message: "message",
  email: "email",
} as const

export type TaskType = (typeof TaskType)[keyof typeof TaskType]

export const CustomFieldType = {
  text: "text",
  number: "number",
  date: "date",
  boolean: "boolean",
  single_select: "single_select",
  multi_select: "multi_select",
  phone: "phone",
  email: "email",
  file: "file",
} as const

export type CustomFieldType = (typeof CustomFieldType)[keyof typeof CustomFieldType]

export const StageType = {
  normal: "normal",
  won: "won",
  lost: "lost",
} as const

export type StageType = (typeof StageType)[keyof typeof StageType]

export const ReportType = {
  TABLE: "TABLE",
  CHART: "CHART",
  PIVOT: "PIVOT",
  SUMMARY: "SUMMARY",
} as const

export type ReportType = (typeof ReportType)[keyof typeof ReportType]

export const ApplicationStatus = {
  PREPARING: "PREPARING",
  DOCUMENTS_COLLECTING: "DOCUMENTS_COLLECTING",
  SUBMITTED: "SUBMITTED",
  UNDER_REVIEW: "UNDER_REVIEW",
  INTERVIEW_SCHEDULED: "INTERVIEW_SCHEDULED",
  ACCEPTED: "ACCEPTED",
  REJECTED: "REJECTED",
  ENROLLED: "ENROLLED",
  CANCELLED: "CANCELLED",
} as const

export type ApplicationStatus = (typeof ApplicationStatus)[keyof typeof ApplicationStatus]

export const VisaStatus = {
  NOT_STARTED: "NOT_STARTED",
  DOCUMENTS_PREPARING: "DOCUMENTS_PREPARING",
  APPOINTMENT_SCHEDULED: "APPOINTMENT_SCHEDULED",
  SUBMITTED: "SUBMITTED",
  APPROVED: "APPROVED",
  REJECTED: "REJECTED",
} as const

export type VisaStatus = (typeof VisaStatus)[keyof typeof VisaStatus]

export const PaymentType = {
  APPLICATION_FEE: "APPLICATION_FEE",
  TUITION_DEPOSIT: "TUITION_DEPOSIT",
  TUITION_FULL: "TUITION_FULL",
  SERVICE_FEE: "SERVICE_FEE",
  VISA_FEE: "VISA_FEE",
  OTHER: "OTHER",
} as const

export type PaymentType = (typeof PaymentType)[keyof typeof PaymentType]

export const PaymentStatus = {
  PENDING: "PENDING",
  PARTIAL: "PARTIAL",
  PAID: "PAID",
  OVERDUE: "OVERDUE",
  REFUNDED: "REFUNDED",
  CANCELLED: "CANCELLED",
} as const

export type PaymentStatus = (typeof PaymentStatus)[keyof typeof PaymentStatus]

export const CustomerPortalAccessStatus = {
  pending: "pending",
  approved: "approved",
  rejected: "rejected",
  revoked: "revoked",
} as const

export type CustomerPortalAccessStatus =
  (typeof CustomerPortalAccessStatus)[keyof typeof CustomerPortalAccessStatus]

export const VisaAppStatus = {
  NOT_STARTED: "NOT_STARTED",
  DOCUMENTS_PREPARING: "DOCUMENTS_PREPARING",
  APPOINTMENT_PENDING: "APPOINTMENT_PENDING",
  APPOINTMENT_SCHEDULED: "APPOINTMENT_SCHEDULED",
  SUBMITTED: "SUBMITTED",
  UNDER_REVIEW: "UNDER_REVIEW",
  ADDITIONAL_DOCS_REQUIRED: "ADDITIONAL_DOCS_REQUIRED",
  APPROVED: "APPROVED",
  REJECTED: "REJECTED",
} as const

export type VisaAppStatus = (typeof VisaAppStatus)[keyof typeof VisaAppStatus]

export const DeadlineType = {
  APPLICATION_DEADLINE: "APPLICATION_DEADLINE",
  DOCUMENT_DEADLINE: "DOCUMENT_DEADLINE",
  VISA_APPOINTMENT: "VISA_APPOINTMENT",
  PAYMENT_DUE: "PAYMENT_DUE",
  ENROLLMENT_DEADLINE: "ENROLLMENT_DEADLINE",
  OTHER: "OTHER",
} as const

export type DeadlineType = (typeof DeadlineType)[keyof typeof DeadlineType]
