import { NextRequest } from "next/server"
import { z } from "zod"
import { PrismaClientKnownRequestError } from "@prisma/client/runtime/client"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { jsonSuccess, badRequest, notFound, forbidden, conflict } from "@/lib/server/responses"
import { ApplicationStatus, VisaStatus } from "@/lib/shared/prisma-enums"

type ApplicationListWhere = {
  workspaceId: string
  contact: { deletedAt: null }
  contactId?: string
  universityId?: string
  status?: ApplicationStatus
  visaStatus?: VisaStatus
}

const applicationCreateSchema = z.object({
  contactId: z.string().cuid(),
  universityId: z.string().cuid(),
  programId: z.string().cuid(),
  dealId: z.string().cuid().optional().nullable(),
  status: z.nativeEnum(ApplicationStatus).optional(),
  notes: z.string().optional().nullable(),
})

const applicationSearchSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  contactId: z.string().cuid().optional(),
  universityId: z.string().cuid().optional(),
  status: z.nativeEnum(ApplicationStatus).optional(),
  visaStatus: z.nativeEnum(VisaStatus).optional(),
})

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "applications", "view"))) {
    return forbidden("Missing permission: applications:view")
  }

  const url = new URL(req.url)
  const validation = applicationSearchSchema.safeParse(Object.fromEntries(url.searchParams))

  if (!validation.success) {
    return badRequest("Invalid search parameters", validation.error.flatten() as Record<string, unknown>)
  }

  const { page, limit, contactId, universityId, status, visaStatus } = validation.data
  const skip = (page - 1) * limit
  const workspaceId = auth.workspace.id

  const where: ApplicationListWhere = { workspaceId, contact: { deletedAt: null } }
  if (contactId) where.contactId = contactId
  if (universityId) where.universityId = universityId
  if (status) where.status = status
  if (visaStatus) where.visaStatus = visaStatus

  const [total, applications] = await Promise.all([
    auth.db.application.count({ where }),
    auth.db.application.findMany({
      where,
      include: {
        contact: { select: { id: true, name: true, email: true, phone: true } },
        university: { select: { id: true, name: true, city: true } },
        program: {
          select: {
            id: true,
            name: true,
            degree: true,
            facultyId: true,
            faculty: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        },
        payments: true,
        deal: {
          select: {
            id: true,
            title: true,
            stageId: true,
            stage: { select: { id: true, name: true, color: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    }),
  ])

  return jsonSuccess({
    applications,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  })
}, { requiredModule: "education" })

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "applications", "create"))) {
    return forbidden("Missing permission: applications:create")
  }

  const parsed = applicationCreateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten() as Record<string, unknown>)
  }

  const { contactId, universityId, programId, dealId, notes, status } = parsed.data
  const workspaceId = auth.workspace.id
  const initialStatus = status ?? ApplicationStatus.PREPARING
  const statusTimestamp = new Date()

  const contact = await auth.db.contact.findFirst({
    where: { id: contactId, workspaceId, deletedAt: null },
  })
  if (!contact) return notFound("Kontakt topilmadi")

  const university = await auth.db.university.findFirst({
    where: { id: universityId, workspaceId },
  })
  if (!university) return notFound("Universitet topilmadi")
  if (!university.isActive) return badRequest("Tanlangan universitet faol emas")

  const program = await auth.db.program.findFirst({
    where: { id: programId, universityId, workspaceId },
  })
  if (!program) return notFound("Dastur topilmadi")
  if (!program.isActive) return badRequest("Tanlangan dastur faol emas")

  if (dealId) {
    const deal = await auth.db.deal.findFirst({
      where: { id: dealId, workspaceId },
    })
    if (!deal) return notFound("Bitim topilmadi")
  }

  const existingActiveApplication = await auth.db.application.findFirst({
    where: {
      contactId,
      universityId,
      programId,
      status: {
        notIn: [ApplicationStatus.REJECTED, ApplicationStatus.CANCELLED],
      },
    },
    select: {
      id: true,
      status: true,
    },
  })

  if (existingActiveApplication) {
    return conflict("Bu talaba uchun ushbu dastur bo'yicha faol ariza allaqachon mavjud")
  }

  try {
    const application = await auth.db.application.create({
      data: {
        workspaceId,
        contactId,
        universityId,
        programId,
        dealId,
        status: initialStatus,
        submittedAt: initialStatus === ApplicationStatus.SUBMITTED ? statusTimestamp : undefined,
        acceptedAt: initialStatus === ApplicationStatus.ACCEPTED ? statusTimestamp : undefined,
        rejectedAt: initialStatus === ApplicationStatus.REJECTED ? statusTimestamp : undefined,
        notes,
      },
      include: {
        contact: { select: { id: true, name: true, email: true } },
        university: { select: { id: true, name: true } },
        program: { select: { id: true, name: true, degree: true } },
      },
    })

    await createAuditLog({
      action: AuditAction.CREATE,
      entityType: "application",
      entityId: application.id,
      payload: parsed.data,
      userId: auth.user.id,
      workspaceId,
      req,
    })

    return jsonSuccess({ application }, 201)
  } catch (error) {
    if (
      error instanceof PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return conflict("Bu talaba uchun ushbu dastur bo'yicha faol ariza allaqachon mavjud")
    }

    throw error
  }
}, { requiredModule: "education" })
