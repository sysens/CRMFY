export const LEAD_STATUS = {
  NEW: "NEW",
  CONTACTED: "CONTACTED",
  QUALIFIED: "QUALIFIED",
  UNQUALIFIED: "UNQUALIFIED",
  CONVERTED: "CONVERTED",
  JUNK: "JUNK",
} as const

export type LeadStatus = (typeof LEAD_STATUS)[keyof typeof LEAD_STATUS]

export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  [LEAD_STATUS.NEW]: "Yangi",
  [LEAD_STATUS.CONTACTED]: "Bog'lanildi",
  [LEAD_STATUS.QUALIFIED]: "Kvalifikatsiya qilindi",
  [LEAD_STATUS.UNQUALIFIED]: "Kvalifikatsiya qilinmadi",
  [LEAD_STATUS.CONVERTED]: "Aylantirildi",
  [LEAD_STATUS.JUNK]: "Keraksiz",
}

export const LEAD_STATUS_COLORS: Record<LeadStatus, string> = {
  [LEAD_STATUS.NEW]: "bg-blue-100 text-blue-800",
  [LEAD_STATUS.CONTACTED]: "bg-yellow-100 text-yellow-800",
  [LEAD_STATUS.QUALIFIED]: "bg-green-100 text-green-800",
  [LEAD_STATUS.UNQUALIFIED]: "bg-gray-100 text-gray-800",
  [LEAD_STATUS.CONVERTED]: "bg-purple-100 text-purple-800",
  [LEAD_STATUS.JUNK]: "bg-red-100 text-red-800",
}

export const DEAL_STATUS = {
  OPEN: "open",
  WON: "won",
  LOST: "lost",
} as const

export type DealStatus = (typeof DEAL_STATUS)[keyof typeof DEAL_STATUS]

export const DEAL_STATUS_LABELS: Record<DealStatus, string> = {
  [DEAL_STATUS.OPEN]: "Ochiq",
  [DEAL_STATUS.WON]: "Yutilgan",
  [DEAL_STATUS.LOST]: "Yo'qotilgan",
}

export const DEAL_STATUS_COLORS: Record<DealStatus, string> = {
  [DEAL_STATUS.OPEN]: "bg-blue-100 text-blue-800",
  [DEAL_STATUS.WON]: "bg-green-100 text-green-800",
  [DEAL_STATUS.LOST]: "bg-red-100 text-red-800",
}

export const TASK_TYPE = {
  CALL: "call",
  EMAIL: "email",
  MEETING: "meeting",
  TODO: "todo",
  FOLLOW_UP: "follow_up",
  REMINDER: "reminder",
} as const

export type TaskType = (typeof TASK_TYPE)[keyof typeof TASK_TYPE]

export const TASK_TYPE_LABELS: Record<TaskType, string> = {
  [TASK_TYPE.CALL]: "Qo'ng'iroq",
  [TASK_TYPE.EMAIL]: "Email",
  [TASK_TYPE.MEETING]: "Uchrashuv",
  [TASK_TYPE.TODO]: "Vazifa",
  [TASK_TYPE.FOLLOW_UP]: "Kuzatib borish",
  [TASK_TYPE.REMINDER]: "Eslatma",
}

export const TASK_TYPE_ICONS: Record<TaskType, string> = {
  [TASK_TYPE.CALL]: "phone",
  [TASK_TYPE.EMAIL]: "mail",
  [TASK_TYPE.MEETING]: "users",
  [TASK_TYPE.TODO]: "check-square",
  [TASK_TYPE.FOLLOW_UP]: "repeat",
  [TASK_TYPE.REMINDER]: "bell",
}

export const TASK_PRIORITY = {
  LOW: "low",
  MEDIUM: "medium",
  HIGH: "high",
  URGENT: "urgent",
} as const

export type TaskPriority = (typeof TASK_PRIORITY)[keyof typeof TASK_PRIORITY]

export const TASK_PRIORITY_LABELS: Record<TaskPriority, string> = {
  [TASK_PRIORITY.LOW]: "Past",
  [TASK_PRIORITY.MEDIUM]: "O'rta",
  [TASK_PRIORITY.HIGH]: "Yuqori",
  [TASK_PRIORITY.URGENT]: "Shoshilinch",
}

export const TASK_PRIORITY_COLORS: Record<TaskPriority, string> = {
  [TASK_PRIORITY.LOW]: "bg-gray-100 text-gray-800",
  [TASK_PRIORITY.MEDIUM]: "bg-blue-100 text-blue-800",
  [TASK_PRIORITY.HIGH]: "bg-orange-100 text-orange-800",
  [TASK_PRIORITY.URGENT]: "bg-red-100 text-red-800",
}

export const CONVERSATION_STATUS = {
  OPEN: "open",
  PENDING: "pending",
  CLOSED: "closed",
} as const

export type ConversationStatus = (typeof CONVERSATION_STATUS)[keyof typeof CONVERSATION_STATUS]

export const CONVERSATION_STATUS_LABELS: Record<ConversationStatus, string> = {
  [CONVERSATION_STATUS.OPEN]: "Ochiq",
  [CONVERSATION_STATUS.PENDING]: "Kutilmoqda",
  [CONVERSATION_STATUS.CLOSED]: "Yopiq",
}

export const MESSAGE_DIRECTION = {
  INBOUND: "inbound",
  OUTBOUND: "outbound",
} as const

export type MessageDirection = (typeof MESSAGE_DIRECTION)[keyof typeof MESSAGE_DIRECTION]

export const CHANNEL_PROVIDER = {
  TELEGRAM: "telegram",
  WHATSAPP: "whatsapp",
  INSTAGRAM: "instagram",
  FACEBOOK: "facebook",
  TIKTOK: "tiktok",
  EMAIL: "email",
} as const

export type ChannelProvider = (typeof CHANNEL_PROVIDER)[keyof typeof CHANNEL_PROVIDER]

export const CHANNEL_PROVIDER_LABELS: Record<ChannelProvider, string> = {
  [CHANNEL_PROVIDER.TELEGRAM]: "Telegram",
  [CHANNEL_PROVIDER.WHATSAPP]: "WhatsApp",
  [CHANNEL_PROVIDER.INSTAGRAM]: "Instagram",
  [CHANNEL_PROVIDER.FACEBOOK]: "Facebook",
  [CHANNEL_PROVIDER.TIKTOK]: "TikTok",
  [CHANNEL_PROVIDER.EMAIL]: "Email",
}

/** "Xabar kelganda" qoidasida tanlanadigan kanallar: "message.received" hodisasi shu nomlar bilan keladi */
export const AUTOMATION_CHANNEL_LABELS: Readonly<Record<string, string>> = { ...CHANNEL_PROVIDER_LABELS, httpsms: "SMS" }

export const CHANNEL_PROVIDER_COLORS: Record<ChannelProvider, string> = {
  [CHANNEL_PROVIDER.TELEGRAM]: "bg-blue-500",
  [CHANNEL_PROVIDER.WHATSAPP]: "bg-green-500",
  [CHANNEL_PROVIDER.INSTAGRAM]: "bg-pink-500",
  [CHANNEL_PROVIDER.FACEBOOK]: "bg-blue-600",
  [CHANNEL_PROVIDER.TIKTOK]: "bg-black",
  [CHANNEL_PROVIDER.EMAIL]: "bg-gray-500",
}

export const USER_ROLE = {
  OWNER: "OWNER",
  ADMIN: "ADMIN",
  CUSTOM: "CUSTOM",
} as const

export type UserRole = (typeof USER_ROLE)[keyof typeof USER_ROLE]

export const USER_ROLE_LABELS: Record<UserRole, string> = {
  [USER_ROLE.OWNER]: "Egasi",
  [USER_ROLE.ADMIN]: "Admin",
  [USER_ROLE.CUSTOM]: "Custom rol",
}

export const APPLICATION_STATUS = {
  DRAFT: "draft",
  SUBMITTED: "submitted",
  UNDER_REVIEW: "under_review",
  DOCUMENTS_REQUIRED: "documents_required",
  ACCEPTED: "accepted",
  REJECTED: "rejected",
  ENROLLED: "enrolled",
  DEFERRED: "deferred",
  WITHDRAWN: "withdrawn",
} as const

export type ApplicationStatus = (typeof APPLICATION_STATUS)[keyof typeof APPLICATION_STATUS]

export const APPLICATION_STATUS_LABELS: Record<ApplicationStatus, string> = {
  [APPLICATION_STATUS.DRAFT]: "Qoralama",
  [APPLICATION_STATUS.SUBMITTED]: "Yuborilgan",
  [APPLICATION_STATUS.UNDER_REVIEW]: "Ko'rib chiqilmoqda",
  [APPLICATION_STATUS.DOCUMENTS_REQUIRED]: "Hujjatlar kerak",
  [APPLICATION_STATUS.ACCEPTED]: "Qabul qilingan",
  [APPLICATION_STATUS.REJECTED]: "Rad etilgan",
  [APPLICATION_STATUS.ENROLLED]: "Ro'yxatga olingan",
  [APPLICATION_STATUS.DEFERRED]: "Kechiktirilgan",
  [APPLICATION_STATUS.WITHDRAWN]: "Qaytarib olingan",
}

export const APPLICATION_STATUS_COLORS: Record<ApplicationStatus, string> = {
  [APPLICATION_STATUS.DRAFT]: "bg-gray-100 text-gray-800",
  [APPLICATION_STATUS.SUBMITTED]: "bg-blue-100 text-blue-800",
  [APPLICATION_STATUS.UNDER_REVIEW]: "bg-yellow-100 text-yellow-800",
  [APPLICATION_STATUS.DOCUMENTS_REQUIRED]: "bg-orange-100 text-orange-800",
  [APPLICATION_STATUS.ACCEPTED]: "bg-green-100 text-green-800",
  [APPLICATION_STATUS.REJECTED]: "bg-red-100 text-red-800",
  [APPLICATION_STATUS.ENROLLED]: "bg-purple-100 text-purple-800",
  [APPLICATION_STATUS.DEFERRED]: "bg-indigo-100 text-indigo-800",
  [APPLICATION_STATUS.WITHDRAWN]: "bg-gray-100 text-gray-600",
}

export const VISA_STATUS = {
  NOT_STARTED: "not_started",
  DOCUMENTS_COLLECTING: "documents_collecting",
  SUBMITTED: "submitted",
  INTERVIEW_SCHEDULED: "interview_scheduled",
  APPROVED: "approved",
  REJECTED: "rejected",
} as const

export type VisaStatus = (typeof VISA_STATUS)[keyof typeof VISA_STATUS]

export const VISA_STATUS_LABELS: Record<VisaStatus, string> = {
  [VISA_STATUS.NOT_STARTED]: "Boshlanmagan",
  [VISA_STATUS.DOCUMENTS_COLLECTING]: "Hujjatlar yig'ilmoqda",
  [VISA_STATUS.SUBMITTED]: "Yuborilgan",
  [VISA_STATUS.INTERVIEW_SCHEDULED]: "Intervyu belgilangan",
  [VISA_STATUS.APPROVED]: "Tasdiqlangan",
  [VISA_STATUS.REJECTED]: "Rad etilgan",
}

export const PAGINATION = {
  DEFAULT_PAGE: 1,
  DEFAULT_LIMIT: 20,
  MAX_LIMIT: 100,
} as const

export const CACHE_TTL = {
  SHORT: 60,
  MEDIUM: 300,
  LONG: 3600,
  DAY: 86400,
} as const

/** Savatchadagi elementlar shuncha kundan keyin avtomatik butunlay o'chiriladi (lib/server/trash.ts). */
export const TRASH_RETENTION_DAYS = 30

export const FILE_SIZE_LIMITS = {
  IMAGE: 5 * 1024 * 1024,
  DOCUMENT: 10 * 1024 * 1024,
  VIDEO: 50 * 1024 * 1024,
  MAX: 100 * 1024 * 1024,
} as const

export const ALLOWED_FILE_TYPES = {
  IMAGE: ["image/jpeg", "image/png", "image/gif", "image/webp"],
  DOCUMENT: ["application/pdf", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  SPREADSHEET: ["application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
} as const

export const DEAL_PRIORITY = {
  LOW: "low",
  MEDIUM: "medium",
  HIGH: "high",
} as const

export type DealPriority = (typeof DEAL_PRIORITY)[keyof typeof DEAL_PRIORITY]

export const DEAL_PRIORITY_LABELS: Record<DealPriority, string> = {
  [DEAL_PRIORITY.LOW]: "Past",
  [DEAL_PRIORITY.MEDIUM]: "O'rta",
  [DEAL_PRIORITY.HIGH]: "Yuqori",
}

export const DEAL_PRIORITY_COLORS: Record<DealPriority, string> = {
  [DEAL_PRIORITY.LOW]: "bg-gray-100 text-gray-800",
  [DEAL_PRIORITY.MEDIUM]: "bg-blue-100 text-blue-800",
  [DEAL_PRIORITY.HIGH]: "bg-red-100 text-red-800",
}

export const CONTACT_STATUS = {
  ACTIVE: "active",
  INACTIVE: "inactive",
  ARCHIVED: "archived",
} as const

export type ContactStatus = (typeof CONTACT_STATUS)[keyof typeof CONTACT_STATUS]

export const CONTACT_STATUS_LABELS: Record<ContactStatus, string> = {
  [CONTACT_STATUS.ACTIVE]: "Faol",
  [CONTACT_STATUS.INACTIVE]: "Nofaol",
  [CONTACT_STATUS.ARCHIVED]: "Arxivlangan",
}

export const AUDIT_ACTIONS = {
  CREATE: "create",
  UPDATE: "update",
  DELETE: "delete",
  EXPORT: "export",
  IMPORT: "import",
  LOGIN: "login",
  LOGOUT: "logout",
  STAGE_CHANGE: "stage_change",
  ASSIGN: "assign",
  UNASSIGN: "unassign",
} as const

export type AuditAction = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS]

export const SLA_STATUS = {
  OK: "ok",
  WARNING: "warning",
  BREACH: "breach",
} as const

export type SlaStatus = (typeof SLA_STATUS)[keyof typeof SLA_STATUS]

export const SLA_STATUS_COLORS: Record<SlaStatus, string> = {
  [SLA_STATUS.OK]: "bg-green-100 text-green-800",
  [SLA_STATUS.WARNING]: "bg-yellow-100 text-yellow-800",
  [SLA_STATUS.BREACH]: "bg-red-100 text-red-800",
}

export const HTTP_STATUS = {
  OK: 200,
  CREATED: 201,
  NO_CONTENT: 204,
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  TOO_MANY_REQUESTS: 429,
  INTERNAL_SERVER_ERROR: 500,
  SERVICE_UNAVAILABLE: 503,
} as const

export const ERROR_CODES = {
  UNAUTHORIZED: "UNAUTHORIZED",
  FORBIDDEN: "FORBIDDEN",
  NOT_FOUND: "NOT_FOUND",
  BAD_REQUEST: "BAD_REQUEST",
  CONFLICT: "CONFLICT",
  RATE_LIMITED: "RATE_LIMITED",
  INTERNAL_ERROR: "INTERNAL_ERROR",
  VALIDATION_ERROR: "VALIDATION_ERROR",
  DATABASE_ERROR: "DATABASE_ERROR",
  NO_WORKSPACE: "NO_WORKSPACE",
} as const

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES]

export interface RateLimitConfig {
  requests: number
  windowMs: number
  identifier?: string
}

export interface QueueConfig {
  name: string
  maxRetries?: number
  retryDelay?: number
  timeout?: number
}

export const QueueConfigValues = {
  TIME_BASED_AUTOMATION_QUEUE: "time-based-automation",
  MESSAGE_QUEUE: "message-queue",
  NOTIFICATION_QUEUE: "notification-queue",
} as const
