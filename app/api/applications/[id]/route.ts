import { NextRequest } from "next/server"
import { Prisma } from "@prisma/client"
import { z } from "zod"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { jsonSuccess, badRequest, notFound, forbidden, conflict } from "@/lib/server/responses"
import { isSupportedCurrencyInput, normalizeCurrencyForStorage } from "@/lib/currency"
import { getApplicationStatusDates } from "@/lib/shared/application-workflow"
import { ApplicationStatus, PaymentStatus, PaymentType, VisaStatus } from "@/lib/shared/prisma-enums"
import { createMentionNotifications } from "@/lib/server/mention-notifications"
import { emitStatusChanged } from "@/lib/server/status-events"

const applicationUpdateSchema = z.object({
  status: z.nativeEnum(ApplicationStatus).optional(),
  visaStatus: z.nativeEnum(VisaStatus).optional(),
  rejectionReason: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
})

const paymentCreateSchema = z.object({
  amount: z.number().int().positive(),
  currency: z.string().default("USD"),
  paymentType: z.nativeEnum(PaymentType),
  status: z.nativeEnum(PaymentStatus).default(PaymentStatus.PENDING),
  dueDate: z.string().datetime().optional().nullable(),
  notes: z.string().optional().nullable(),
})

type Params = { id: string }

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  if (!(await hasResourceActionForAuth(auth, "applications", "view"))) {
    return forbidden("Missing permission: applications:view")
  }

  const applicationId = params?.id
  if (!applicationId) return badRequest("Application ID required")

  const application = await auth.db.application.findFirst({
    where: { id: applicationId, workspaceId: auth.workspace.id },
    include: {
      contact: true,
      university: true,
      program: true,
      payments: { orderBy: { createdAt: "desc" } },
    },
  })

  if (!application) return notFound("Ariza topilmadi")
  return jsonSuccess({ application })
}, { requiredModule: "education" })

export const PATCH = withAuth(async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  if (!(await hasResourceActionForAuth(auth, "applications", "edit"))) {
    return forbidden("Missing permission: applications:edit")
  }

  const parsed = applicationUpdateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten())
  }

  const existing = await auth.db.application.findFirst({
    where: { id: params?.id, workspaceId: auth.workspace.id },
    include: {
      contact: { select: { name: true } },
      university: { select: { name: true } },
      program: { select: { name: true } },
    },
  })
  if (!existing) return notFound("Ariza topilmadi")

  const updateData: Prisma.ApplicationUpdateInput = { ...parsed.data }
  if (parsed.data.status && parsed.data.status !== existing.status) {
    const now = new Date()
    updateData.statusChangedAt = now
    Object.assign(updateData, getApplicationStatusDates(existing, parsed.data.status, now))
  }

  let application
  try {
    application = await auth.db.application.update({
      where: { id: existing.id },
      data: updateData,
      include: {
        contact: { select: { id: true, name: true, email: true } },
        university: { select: { id: true, name: true } },
        program: { select: { id: true, name: true, degree: true } },
        payments: true,
      },
    })
  } catch (error) {
    // Bekor qilingan ariza qayta ochilganda shu dastur bo'yicha boshqa faol ariza bo'lishi mumkin
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return conflict("Bu talaba uchun ushbu dastur bo'yicha faol ariza allaqachon mavjud")
    }
    throw error
  }

  await createAuditLog({
    action: AuditAction.UPDATE,
    entityType: "application",
    entityId: existing.id,
    payload: { previousStatus: existing.status, ...parsed.data },
    userId: auth.user.id,
    workspaceId: auth.workspace.id,
    req,
  })

  if (parsed.data.status) {
    await emitStatusChanged({
      workspaceId: auth.workspace.id,
      entity: "application",
      entityId: existing.id,
      fromStatus: existing.status,
      toStatus: parsed.data.status,
      actorUserId: auth.user.id,
    })
  }

  if (parsed.data.notes && parsed.data.notes !== existing.notes) {
    await createMentionNotifications({
      auth,
      body: parsed.data.notes,
      previousBody: existing.notes,
      entity: existing,
      entityTitle: `${existing.contact.name || "Mijoz"} - ${existing.university.name} / ${existing.program.name}`,
      entityType: "application",
      workspaceId: auth.workspace.id,
    })
  }

  return jsonSuccess({ application })
}, { requiredModule: "education" })

export const DELETE = withAuth(async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  if (!(await hasResourceActionForAuth(auth, "applications", "delete"))) {
    return forbidden("Missing permission: applications:delete")
  }

  const applicationId = params?.id
  if (!applicationId) return badRequest("Application ID required")

  const application = await auth.db.application.findFirst({
    where: { id: applicationId, workspaceId: auth.workspace.id },
  })
  if (!application) return notFound("Ariza topilmadi")

  await auth.db.application.delete({ where: { id: applicationId } })
  await createAuditLog({
    action: AuditAction.DELETE,
    entityType: "application",
    entityId: applicationId,
    payload: {
      contactId: application.contactId,
      universityId: application.universityId,
      programId: application.programId,
      status: application.status,
    },
    userId: auth.user.id,
    workspaceId: auth.workspace.id,
    req,
  })
  return jsonSuccess({ success: true })
}, { requiredModule: "education" })

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  if (!(await hasResourceActionForAuth(auth, "applications", "edit"))) {
    return forbidden("Missing permission: applications:edit")
  }

  const url = new URL(req.url)
  const action = url.searchParams.get("action")

  if (action === "add-payment") {
    const parsed = paymentCreateSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return badRequest("Invalid body", parsed.error.flatten())
    }
    if (!isSupportedCurrencyInput(parsed.data.currency)) {
      return badRequest("Bu valyuta qo'llab-quvvatlanmaydi. Ruxsat etilganlari: USD, UZS, RUB, EUR, TR")
    }

    const applicationId = params?.id
    if (!applicationId) return badRequest("Application ID required")

    const application = await auth.db.application.findFirst({
      where: { id: applicationId, workspaceId: auth.workspace.id },
    })
    if (!application) return notFound("Ariza topilmadi")

    const payment = await auth.db.applicationPayment.create({
      data: {
        workspaceId: auth.workspace.id,
        applicationId,
        amount: parsed.data.amount,
        currency: normalizeCurrencyForStorage(parsed.data.currency),
        paymentType: parsed.data.paymentType,
        status: parsed.data.status,
        dueDate: parsed.data.dueDate ? new Date(parsed.data.dueDate) : null,
        notes: parsed.data.notes,
      },
    })

    await createAuditLog({
      action: AuditAction.UPDATE,
      entityType: "application",
      entityId: applicationId,
      payload: { change: "payment_created", paymentId: payment.id, ...parsed.data },
      userId: auth.user.id,
      workspaceId: auth.workspace.id,
      req,
    })

    return jsonSuccess({ payment }, 201)
  }

  return badRequest("Invalid action")
}, { requiredModule: "education" })
