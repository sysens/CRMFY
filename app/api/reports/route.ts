/**
 * Reports API Route
 * 
 * GET - Get all reports or single report by ID
 * POST - Create new report or run existing report
 * PATCH - Update report
 * DELETE - Delete report
 */

import { NextRequest } from "next/server"
import { z } from "zod"
import { ReportType } from "@/lib/shared/prisma-enums"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { reportService } from "@/lib/server/services"
import { jsonSuccess, badRequest, notFound, forbidden } from "@/lib/server/responses"
import { MAX_CONFIG_SIZE_BYTES, validateJsonSize } from "@/lib/validations/json-limits"

type ReportEntity = "applications" | "deals" | "contacts"

interface ReportEntityAccess {
  applications: boolean
  contacts: boolean
  deals: boolean
}

interface ReportRunAccessScope {
  allowedEntities: ReadonlyArray<ReportEntity>
  canViewAllContacts: boolean
  canViewAllDeals: boolean
  userId: string
}

const reportFilterValueSchema = z.union([z.string(), z.number(), z.boolean(), z.null()])
const reportFilterSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("legacy"),
    field: z.string().min(1),
    operator: z.enum(["equals", "contains", "gt", "lt", "gte", "lte"]),
    value: reportFilterValueSchema,
  }),
  z.object({
    kind: z.literal("serviceType"),
    serviceTypeId: z.string().trim().min(1),
  }),
  z.object({
    kind: z.literal("university"),
    universityId: z.string().trim().min(1),
  }),
  z.object({
    kind: z.literal("stage"),
    stageId: z.string().trim().min(1),
  }),
])

const reportConfigSchema = z.object({
  entity: z.enum(["applications", "deals", "contacts"]),
  columns: z.array(z.string()).optional(),
  filters: z.array(reportFilterSchema).max(20).optional(),
  groupBy: z.array(z.string()).max(5).optional(),
  orderBy: z.object({
    field: z.string(),
    direction: z.enum(["asc", "desc"]),
  }).optional(),
  chartType: z.string().optional(),
  dateRange: z.object({
    start: z.string().optional(),
    end: z.string().optional(),
    preset: z.string().optional(),
  }).optional(),
}).refine(
  (data) => validateJsonSize(data, MAX_CONFIG_SIZE_BYTES),
  { message: `Hisobot sozlamalari ${MAX_CONFIG_SIZE_BYTES / 1024} KB dan oshmasligi kerak` }
)

const reportNameSchema = z
  .string()
  .trim()
  .min(1, "Hisobot nomi kiritilishi kerak")
  .max(100, "Hisobot nomi 100 ta belgidan oshmasligi kerak")
const reportDescriptionSchema = z
  .string()
  .max(500, "Tavsif 500 ta belgidan oshmasligi kerak")
  .optional()
  .nullable()

const reportCreateSchema = z.object({
  name: reportNameSchema,
  description: reportDescriptionSchema,
  type: z.nativeEnum(ReportType),
  config: reportConfigSchema,
  schedule: z.string().max(50).optional().nullable(),
  isPublic: z.boolean().default(false),
})

const reportUpdateSchema = z.object({
  name: reportNameSchema.optional(),
  description: reportDescriptionSchema,
  type: z.nativeEnum(ReportType).optional(),
  config: reportConfigSchema.optional(),
  schedule: z.string().max(50).optional().nullable(),
  isPublic: z.boolean().optional(),
})

const REPORT_NOT_FOUND = "Hisobot topilmadi"
const REPORT_ID_REQUIRED = "Hisobot ID ko'rsatilmagan"
const REPORT_NOT_MANAGEABLE = "Hisobot topilmadi yoki uni o'zgartirishga ruxsatingiz yo'q"
const REPORT_ENTITY_FORBIDDEN = "Tanlangan ma'lumot manbasini ko'rish huquqingiz yo'q, shuning uchun undan hisobot tuzib bo'lmaydi"

function invalidReportBody(fieldErrors: { name?: string[]; description?: string[] }) {
  return badRequest(
    fieldErrors.name?.[0] ?? fieldErrors.description?.[0] ?? "Hisobot ma'lumotlari noto'g'ri",
    fieldErrors
  )
}

function isWorkspaceAdmin(auth: AuthenticatedContext): boolean {
  return auth.user.isAdmin || auth.member.role === "admin"
}

async function getReportEntityAccess(auth: AuthenticatedContext): Promise<ReportEntityAccess> {
  const [applications, contacts, deals] = await Promise.all([
    hasResourceActionForAuth(auth, "applications", "view"),
    hasResourceActionForAuth(auth, "contacts", "view"),
    hasResourceActionForAuth(auth, "deals", "view"),
  ])

  return {
    applications,
    contacts,
    deals,
  }
}

function toAllowedReportEntities(access: ReportEntityAccess): ReportEntity[] {
  return (["applications", "contacts", "deals"] as const).filter((entity) => access[entity])
}

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "reports", "view"))) {
    return forbidden("Missing permission: reports:view")
  }

  const url = new URL(req.url)
  const id = url.searchParams.get("id")
  const action = url.searchParams.get("action")
  const allowedEntities = toAllowedReportEntities(await getReportEntityAccess(auth))

  if (action === "metadata") {
    const [serviceTypes, universities, pipelines] = await Promise.all([
      prisma.serviceType.findMany({
        where: { workspaceId: auth.workspace.id },
        select: { id: true, key: true, name: true },
        orderBy: { name: "asc" },
      }),
      prisma.university.findMany({
        where: { workspaceId: auth.workspace.id, isActive: true },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      }),
      prisma.pipeline.findMany({
        where: {
          workspaceId: auth.workspace.id,
          deletedAt: null,
          // Bosqich filtri faqat bitimlarga qo'llanadi
          entityType: "deals",
          NOT: { name: { startsWith: "__crmfy_" } },
        },
        select: {
          id: true,
          name: true,
          stages: {
            where: { deletedAt: null },
            select: { id: true, name: true, order: true, stageType: true },
            orderBy: [{ order: "asc" }, { createdAt: "asc" }],
          },
        },
        orderBy: { createdAt: "asc" },
      }),
    ])

    return jsonSuccess({ serviceTypes, universities, pipelines })
  }

  if (id) {
    const report = await reportService.findById(id, auth.workspace.id, auth.user.id, allowedEntities)
    if (!report) return notFound(REPORT_NOT_FOUND)
    return jsonSuccess({ report })
  }

  const reports = await reportService.findMany(auth.workspace.id, auth.user.id, allowedEntities)
  return jsonSuccess({ reports })
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const url = new URL(req.url)
  const action = url.searchParams.get("action")

  if (action === "run") {
    if (!(await hasResourceActionForAuth(auth, "reports", "view"))) {
      return forbidden("Missing permission: reports:view")
    }

    const id = url.searchParams.get("id")
    if (!id) return badRequest(REPORT_ID_REQUIRED)

    const [entityAccess, canViewAllContacts, canViewAllDeals] = await Promise.all([
      getReportEntityAccess(auth),
      hasPermissionForAuth(auth, "contacts:view_all"),
      hasPermissionForAuth(auth, "deals:view_all"),
    ])

    const scope: ReportRunAccessScope = {
      allowedEntities: toAllowedReportEntities(entityAccess),
      canViewAllContacts,
      canViewAllDeals,
      userId: auth.user.id,
    }

    const result = await reportService.run(id, auth.workspace.id, auth.user.id, scope)
    if (!result) return notFound(REPORT_NOT_FOUND)

    return jsonSuccess(result)
  }

  if (!(await hasResourceActionForAuth(auth, "reports", "create"))) {
    return forbidden("Missing permission: reports:create")
  }

  const parsed = reportCreateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return invalidReportBody(parsed.error.flatten().fieldErrors)
  }

  if (!(await getReportEntityAccess(auth))[parsed.data.config.entity]) {
    return forbidden(REPORT_ENTITY_FORBIDDEN)
  }

  const report = await reportService.create({
    workspaceId: auth.workspace.id,
    creatorId: auth.user.id,
    name: parsed.data.name,
    description: parsed.data.description,
    type: parsed.data.type,
    config: parsed.data.config as Parameters<typeof reportService.create>[0]["config"],
    schedule: parsed.data.schedule,
    isPublic: parsed.data.isPublic,
  })

  return jsonSuccess({ report }, 201)
})

export const PATCH = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "reports", "edit"))) {
    return forbidden("Missing permission: reports:edit")
  }

  const url = new URL(req.url)
  const id = url.searchParams.get("id")

  if (!id) return badRequest(REPORT_ID_REQUIRED)

  const parsed = reportUpdateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return invalidReportBody(parsed.error.flatten().fieldErrors)
  }

  if (parsed.data.config && !(await getReportEntityAccess(auth))[parsed.data.config.entity]) {
    return forbidden(REPORT_ENTITY_FORBIDDEN)
  }

  const report = await reportService.update(id, auth.workspace.id, auth.user.id, {
    name: parsed.data.name,
    description: parsed.data.description,
    type: parsed.data.type,
    config: parsed.data.config as Parameters<typeof reportService.update>[3]["config"],
    schedule: parsed.data.schedule,
    isPublic: parsed.data.isPublic,
  }, isWorkspaceAdmin(auth))

  if (!report) return notFound(REPORT_NOT_MANAGEABLE)

  return jsonSuccess({ report })
})

export const DELETE = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "reports", "delete"))) {
    return forbidden("Missing permission: reports:delete")
  }

  const url = new URL(req.url)
  const id = url.searchParams.get("id")

  if (!id) return badRequest(REPORT_ID_REQUIRED)

  const deleted = await reportService.delete(id, auth.workspace.id, auth.user.id, isWorkspaceAdmin(auth))
  if (!deleted) return notFound(REPORT_NOT_MANAGEABLE)

  return jsonSuccess({ success: true })
})
