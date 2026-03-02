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
import { ReportType } from "@prisma/client"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { reportService } from "@/lib/server/services"
import { jsonSuccess, badRequest, notFound, forbidden } from "@/lib/server/responses"
import { MAX_CONFIG_SIZE_BYTES, validateJsonSize } from "@/lib/validations/json-limits"

const reportConfigSchema = z.object({
  entity: z.string(),
  columns: z.array(z.string()).optional(),
  filters: z.array(z.object({
    field: z.string(),
    operator: z.string(),
    value: z.unknown(),
  })).max(20).optional(),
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
  { message: `Config exceeds maximum size of ${MAX_CONFIG_SIZE_BYTES / 1024}KB` }
)

const reportCreateSchema = z.object({
  name: z.string().min(1).max(100),
  description: z.string().max(500).optional().nullable(),
  type: z.nativeEnum(ReportType),
  config: reportConfigSchema,
  schedule: z.string().max(50).optional().nullable(),
  isPublic: z.boolean().default(false),
})

const reportUpdateSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  description: z.string().max(500).optional().nullable(),
  config: reportConfigSchema.optional(),
  schedule: z.string().max(50).optional().nullable(),
  isPublic: z.boolean().optional(),
})

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "reports", "view"))) {
    return forbidden("Missing permission: reports:view")
  }

  const url = new URL(req.url)
  const id = url.searchParams.get("id")

  if (id) {
    const report = await reportService.findById(id, auth.workspace.id, auth.user.id)
    if (!report) return notFound("Report not found")
    return jsonSuccess({ report })
  }

  const reports = await reportService.findMany(auth.workspace.id, auth.user.id)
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
    if (!id) return badRequest("Report ID required")

    const result = await reportService.run(id, auth.workspace.id, auth.user.id)
    if (!result) return notFound("Report not found")

    return jsonSuccess(result)
  }

  if (!(await hasResourceActionForAuth(auth, "reports", "create"))) {
    return forbidden("Missing permission: reports:create")
  }

  const parsed = reportCreateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten() as Record<string, unknown>)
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

  if (!id) return badRequest("Report ID required")

  const parsed = reportUpdateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten() as Record<string, unknown>)
  }

  const report = await reportService.update(id, auth.workspace.id, auth.user.id, {
    name: parsed.data.name,
    description: parsed.data.description,
    config: parsed.data.config as Parameters<typeof reportService.update>[3]["config"],
    schedule: parsed.data.schedule,
    isPublic: parsed.data.isPublic,
  })

  if (!report) return notFound("Report not found or you don't have permission")

  return jsonSuccess({ report })
})

export const DELETE = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "reports", "delete"))) {
    return forbidden("Missing permission: reports:delete")
  }

  const url = new URL(req.url)
  const id = url.searchParams.get("id")

  if (!id) return badRequest("Report ID required")

  const deleted = await reportService.delete(id, auth.workspace.id, auth.user.id)
  if (!deleted) return notFound("Report not found or you don't have permission")

  return jsonSuccess({ success: true })
})
