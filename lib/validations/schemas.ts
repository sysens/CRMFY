import { z } from "zod"
import { Provider } from "@/lib/shared/prisma-enums"

const Priority = {
  LOW: "LOW",
  MEDIUM: "MEDIUM", 
  HIGH: "HIGH",
  URGENT: "URGENT",
} as const

export const jsonValueSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.date(),
  z.array(z.string()),
  z.array(z.number()),
  z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
  z.null(),
])

export const customFieldValueSchema = z.object({
  fieldId: z.string().min(1),
  value: jsonValueSchema,
})

export const identitySchema = z.object({
  provider: z.nativeEnum(Provider),
  externalId: z.string().min(1),
  username: z.string().optional(),
  phone: z.string().optional(),
})

export const idParamSchema = z.object({
  id: z.string().min(1, "ID majburiy"),
})

export const uuidSchema = z.string().uuid("Noto'g'ri ID formati")

export const emailSchema = z.string().email("Noto'g'ri email formati").max(255)

export const phoneSchema = z.string()
  .min(9, "Telefon raqami juda qisqa")
  .max(20, "Telefon raqami juda uzun")
  .regex(/^[+]?[\d\s()-]+$/, "Noto'g'ri telefon formati")

export const dateRangeSchema = z.object({
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
}).refine((data) => {
  if (data.startDate && data.endDate) {
    return data.startDate <= data.endDate
  }
  return true
}, { message: "Boshlanish sanasi tugash sanasidan oldin bo'lishi kerak" })

export const sortSchema = z.object({
  sortBy: z.string().optional(),
  sortOrder: z.enum(["asc", "desc"]).default("desc"),
})

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(8, "Parol kamida 8 ta belgi bo'lishi kerak"),
})

export const registerSchema = z.object({
  name: z.string().min(2, "Ism kamida 2 ta belgi bo'lishi kerak").max(100),
  email: emailSchema,
  password: z.string()
    .min(8, "Parol kamida 8 ta belgi bo'lishi kerak")
    .max(128, "Parol juda uzun"),
})

export const taskCreateSchema = z.object({
  title: z.string().trim().min(1, "Sarlavha majburiy").max(500),
  description: z.string().max(5000).optional(),
  dueAt: z.coerce.date().optional(),
  priority: z.nativeEnum(Priority).default(Priority.MEDIUM),
  dealId: z.string().optional(),
  contactId: z.string().optional(),
  assigneeIds: z.array(z.string()).optional(),
})

export const taskUpdateSchema = taskCreateSchema.partial().extend({
  isDone: z.boolean().optional(),
})

export const contactCreateSchema = z.object({
  name: z.string().trim().min(1).optional(),
  phone: z.string().trim().min(1).optional(),
  email: z.string().email().optional(),
  serviceTypeId: z.string().trim().min(1).optional().nullable(),
  universityId: z.string().trim().min(1).optional().nullable(),
  facultyId: z.string().trim().min(1).optional().nullable(),
  programId: z.string().trim().min(1).optional().nullable(),
  ownerId: z.string().optional(),
  leadSource: z.string().trim().min(1).optional(),
  leadSourceId: z.string().trim().min(1).optional(),
  identities: z.array(identitySchema).optional(),
  customFields: z.array(customFieldValueSchema).optional(),
  utmSource: z.string().optional(),
  utmMedium: z.string().optional(),
  utmCampaign: z.string().optional(),
  utmTerm: z.string().optional(),
  utmContent: z.string().optional(),
  randevuRegistrationNumber: z.string().trim().max(100).optional(),
  randevuDocumentNumber: z.string().trim().max(100).optional(),
  randevuPhone: z.string().trim().max(50).optional(),
  randevuEmail: z.string().trim().max(255).optional(),
})

export const dealCreateSchema = z.object({
  title: z.string().trim().min(1).max(255),
  pipelineId: z.string().min(1),
  stageId: z.string().min(1),
  contactId: z.string().optional(),
  contactName: z.string().trim().min(1).max(255).optional(),
  serviceTypeId: z.string().trim().min(1).optional().nullable(),
  universityId: z.string().trim().min(1).optional().nullable(),
  facultyId: z.string().trim().min(1).optional().nullable(),
  programId: z.string().trim().min(1).optional().nullable(),
  ownerId: z.string().optional(),
  // Tiyin/sentlarda butun, manfiy emas (Deal.valueCents turi alohida migratsiya qilinadi)
  valueCents: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  currency: z.string().trim().min(1).max(10).optional(),
  leadSource: z.string().trim().min(1).optional(),
  leadSourceId: z.string().trim().min(1).optional(),
  customFields: z.array(customFieldValueSchema).optional(),
  utmSource: z.string().optional(),
  utmMedium: z.string().optional(),
  utmCampaign: z.string().optional(),
  utmTerm: z.string().optional(),
  utmContent: z.string().optional(),
})

export type DealCreateInput = z.infer<typeof dealCreateSchema>

/** Query-string boolean: faqat "true"/"1" → true; "false"/"0"/bo'sh → false */
export const queryBooleanSchema = z.preprocess(
  (value) => {
    if (typeof value === "boolean") return value
    if (typeof value === "string") {
      const normalized = value.trim().toLowerCase()
      if (normalized === "true" || normalized === "1") return true
      if (normalized === "false" || normalized === "0" || normalized === "") return false
    }
    return value
  },
  z.boolean()
)

export const paginationSchema = z.object({
  page: z.coerce.number().min(1).default(1),
  limit: z.coerce.number().min(1).max(200).default(50),
})

export const dealSearchSchema = paginationSchema.extend({
  pipelineId: z.string().optional(),
  stageId: z.string().optional(),
  contactId: z.string().optional(),
  ownerId: z.string().optional(),
  status: z.string().optional(),
  q: z.string().optional(),
  leadSource: z.string().optional(),
  leadSourceId: z.string().optional(),
})

export const contactSearchSchema = paginationSchema.extend({
  q: z.string().optional(),
  // z.coerce.boolean() "false" ni true qilardi
  includeArchived: queryBooleanSchema.default(false),
  leadSource: z.string().optional(),
  leadSourceId: z.string().optional(),
  ownerId: z.string().optional(),
  cursor: z.string().optional(),
})

export const leadSearchSchema = paginationSchema.extend({
  q: z.string().optional(),
  status: z.string().optional(),
  pipelineId: z.string().optional(),
  leadSourceId: z.string().optional(),
  ownerId: z.string().optional(),
})

export function validateBody<T>(schema: z.ZodSchema<T>, data: unknown): { success: true; data: T } | { success: false; error: z.ZodError } {
  const result = schema.safeParse(data)
  if (result.success) {
    return { success: true, data: result.data }
  }
  return { success: false, error: result.error }
}

export function validateQuery<T>(schema: z.ZodSchema<T>, searchParams: URLSearchParams): { success: true; data: T } | { success: false; error: z.ZodError } {
  const params: Record<string, string> = {}
  searchParams.forEach((value, key) => {
    params[key] = value
  })
  return validateBody(schema, params)
}

export const webhookPayloadSchema = z.object({
  event: z.string().min(1),
  data: z.record(z.string(), z.unknown()),
  timestamp: z.coerce.date().optional(),
})

export const automationRuleSchema = z.object({
  name: z.string().min(1).max(255),
  trigger: z.string().min(1),
  conditions: z.array(z.object({
    field: z.string(),
    operator: z.enum(["eq", "neq", "gt", "gte", "lt", "lte", "contains", "not_contains"]),
    value: z.union([z.string(), z.number(), z.boolean()]),
  })).optional(),
  actions: z.array(z.object({
    type: z.string(),
    config: z.record(z.string(), z.unknown()),
  })),
  isActive: z.boolean().default(true),
})

export const noteSchema = z.object({
  content: z.string().min(1).max(10000),
  isPinned: z.boolean().default(false),
})

export const messageSchema = z.object({
  content: z.string().min(1).max(5000),
  attachments: z.array(z.object({
    url: z.string().url(),
    type: z.string(),
    name: z.string(),
    size: z.number().optional(),
  })).optional(),
})

export interface ZodFlattenedError {
  formErrors: string[]
  fieldErrors: Record<string, string[] | undefined>
}

export function formatZodError(error: z.ZodError): ZodFlattenedError {
  return error.flatten()
}

export function zodErrorToRecord(error: z.ZodError): Record<string, unknown> {
  return error.flatten() as Record<string, unknown>
}
