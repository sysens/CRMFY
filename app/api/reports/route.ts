import { NextRequest } from "next/server"
import { z } from "zod"
import { ReportType, Prisma } from "@prisma/client"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"
import { jsonSuccess, badRequest, notFound, forbidden } from "@/lib/server/response"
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
  const url = new URL(req.url)
  const id = url.searchParams.get("id")

  if (id) {
    const report = await prisma.savedReport.findFirst({
      where: { 
        id, 
        workspaceId: auth.workspace.id,
        OR: [
          { creatorId: auth.user.id },
          { isPublic: true },
        ],
      },
    })
    if (!report) return notFound("Report not found")
    return jsonSuccess({ report })
  }

  const reports = await prisma.savedReport.findMany({
    where: {
      workspaceId: auth.workspace.id,
      OR: [
        { creatorId: auth.user.id },
        { isPublic: true },
      ],
    },
    orderBy: { updatedAt: "desc" },
  })

  return jsonSuccess({ reports })
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const url = new URL(req.url)
  const action = url.searchParams.get("action")

  if (action === "run") {
    const id = url.searchParams.get("id")
    if (!id) return badRequest("Report ID required")

    const report = await prisma.savedReport.findFirst({
      where: { 
        id, 
        workspaceId: auth.workspace.id,
        OR: [
          { creatorId: auth.user.id },
          { isPublic: true },
        ],
      },
    })
    if (!report) return notFound("Report not found")

    const config = report.config as Record<string, unknown>
    const entity = config.entity as string
    const filters = config.filters as Array<{ field: string; operator: string; value: unknown }> | undefined

    let data: unknown[] = []
    const where: Record<string, unknown> = { workspaceId: auth.workspace.id }

    if (filters) {
      for (const filter of filters) {
        switch (filter.operator) {
          case "equals":
            where[filter.field] = filter.value
            break
          case "contains":
            where[filter.field] = { contains: filter.value, mode: "insensitive" }
            break
          case "gt":
            where[filter.field] = { gt: filter.value }
            break
          case "lt":
            where[filter.field] = { lt: filter.value }
            break
          case "gte":
            where[filter.field] = { gte: filter.value }
            break
          case "lte":
            where[filter.field] = { lte: filter.value }
            break
        }
      }
    }

    switch (entity) {
      case "applications":
        data = await prisma.application.findMany({
          where: where as Prisma.ApplicationWhereInput,
          include: {
            contact: { select: { id: true, name: true, email: true } },
            university: { select: { id: true, name: true } },
            program: { select: { id: true, name: true } },
          },
          take: 1000,
        })
        break
      case "deals":
        data = await prisma.deal.findMany({
          where: where as Prisma.DealWhereInput,
          include: {
            contact: { select: { id: true, name: true } },
            owner: { select: { id: true, name: true } },
            stage: { select: { id: true, name: true } },
          },
          take: 1000,
        })
        break
      case "contacts":
        data = await prisma.contact.findMany({
          where: where as Prisma.ContactWhereInput,
          take: 1000,
        })
        break
      case "commissions":
        data = await prisma.commissionEarning.findMany({
          where: where as Prisma.CommissionEarningWhereInput,
          include: {
            application: {
              include: {
                contact: { select: { id: true, name: true } },
                university: { select: { id: true, name: true } },
              },
            },
          },
          take: 1000,
        })
        break
    }

    await prisma.savedReport.update({
      where: { id },
      data: { lastRunAt: new Date() },
    })

    return jsonSuccess({ data, report })
  }

  const parsed = reportCreateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten() as Record<string, unknown>)
  }

  const report = await prisma.savedReport.create({
    data: {
      workspaceId: auth.workspace.id,
      creatorId: auth.user.id,
      name: parsed.data.name,
      description: parsed.data.description,
      type: parsed.data.type,
      config: parsed.data.config as Prisma.InputJsonValue,
      schedule: parsed.data.schedule,
      isPublic: parsed.data.isPublic,
    },
  })

  return jsonSuccess({ report }, 201)
})

export const PATCH = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const url = new URL(req.url)
  const id = url.searchParams.get("id")

  if (!id) return badRequest("Report ID required")

  const parsed = reportUpdateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten() as Record<string, unknown>)
  }

  const existing = await prisma.savedReport.findFirst({
    where: { id, workspaceId: auth.workspace.id, creatorId: auth.user.id },
  })
  if (!existing) return notFound("Report not found or you don't have permission")

const report = await prisma.savedReport.update({
      where: { id },
      data: {
        name: parsed.data.name,
        description: parsed.data.description,
        config: parsed.data.config as Prisma.InputJsonValue,
        schedule: parsed.data.schedule,
        isPublic: parsed.data.isPublic,
      },
    })

  return jsonSuccess({ report })
})

export const DELETE = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const url = new URL(req.url)
  const id = url.searchParams.get("id")

  if (!id) return badRequest("Report ID required")

  const existing = await prisma.savedReport.findFirst({
    where: { id, workspaceId: auth.workspace.id, creatorId: auth.user.id },
  })
  if (!existing) return notFound("Report not found or you don't have permission")

  await prisma.savedReport.delete({ where: { id } })
  return jsonSuccess({ success: true })
})
