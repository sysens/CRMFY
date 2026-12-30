import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { jsonSuccess, badRequest, notFound, forbidden } from "@/lib/server/responses"
import { DeadlineType } from "@/lib/shared/prisma-enums"

const deadlineCreateSchema = z.object({
  type: z.nativeEnum(DeadlineType),
  title: z.string().trim().min(1, "Muddat nomini kiriting").max(200, "Muddat nomi 200 ta belgidan oshmasin"),
  dueDate: z.string().datetime(),
  description: z.string().optional().nullable(),
})

const deadlineUpdateSchema = z.object({
  type: z.nativeEnum(DeadlineType).optional(),
  title: z.string().trim().min(1, "Muddat nomini kiriting").max(200, "Muddat nomi 200 ta belgidan oshmasin").optional(),
  dueDate: z.string().datetime().optional(),
  description: z.string().optional().nullable(),
  isCompleted: z.boolean().optional(),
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
  })
  if (!application) return notFound("Ariza topilmadi")

  const deadlines = await auth.db.applicationDeadline.findMany({
    where: { applicationId },
    orderBy: { dueDate: "asc" },
  })

  return jsonSuccess({ deadlines })
}, { requiredModule: "education" })

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  if (!(await hasResourceActionForAuth(auth, "applications", "edit"))) {
    return forbidden("Missing permission: applications:edit")
  }

  const parsed = deadlineCreateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten() as Record<string, unknown>)
  }

  const applicationId = params?.id
  if (!applicationId) return badRequest("Application ID required")

  const application = await auth.db.application.findFirst({
    where: { id: applicationId, workspaceId: auth.workspace.id },
  })
  if (!application) return notFound("Ariza topilmadi")

  const deadline = await auth.db.applicationDeadline.create({
    data: {
      workspaceId: auth.workspace.id,
      applicationId,
      type: parsed.data.type,
      title: parsed.data.title,
      dueDate: new Date(parsed.data.dueDate),
      description: parsed.data.description,
    },
  })

  await createAuditLog({
    action: AuditAction.UPDATE,
    entityType: "application",
    entityId: applicationId,
    payload: { change: "deadline_created", deadlineId: deadline.id, ...parsed.data },
    userId: auth.user.id,
    workspaceId: auth.workspace.id,
    req,
  })

  return jsonSuccess({ deadline }, 201)
}, { requiredModule: "education" })

export const PATCH = withAuth(async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  if (!(await hasResourceActionForAuth(auth, "applications", "edit"))) {
    return forbidden("Missing permission: applications:edit")
  }

  const url = new URL(req.url)
  const deadlineId = url.searchParams.get("deadlineId")

  if (!deadlineId) return badRequest("Deadline ID required")

  const parsed = deadlineUpdateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten() as Record<string, unknown>)
  }

  const applicationId = params?.id
  if (!applicationId) return badRequest("Application ID required")

  const application = await auth.db.application.findFirst({
    where: { id: applicationId, workspaceId: auth.workspace.id },
  })
  if (!application) return notFound("Ariza topilmadi")

  const existing = await auth.db.applicationDeadline.findFirst({
    where: { id: deadlineId, applicationId },
  })
  if (!existing) return notFound("Muddat topilmadi")

  const updateData: Record<string, unknown> = {}

  if (parsed.data.type !== undefined) updateData.type = parsed.data.type
  if (parsed.data.title !== undefined) updateData.title = parsed.data.title
  if (parsed.data.dueDate !== undefined) updateData.dueDate = new Date(parsed.data.dueDate)
  if (parsed.data.description !== undefined) updateData.description = parsed.data.description
  if (parsed.data.isCompleted !== undefined) {
    updateData.isCompleted = parsed.data.isCompleted
    if (parsed.data.isCompleted && !existing.completedAt) {
      updateData.completedAt = new Date()
    } else if (!parsed.data.isCompleted) {
      updateData.completedAt = null
    }
  }
  // Muddat ko'chirilsa yoki qayta ochilsa, "muddat yaqinlashdi" eventi yana bir marta chiqishi kerak.
  const isMoved =
    parsed.data.dueDate !== undefined && new Date(parsed.data.dueDate).getTime() !== existing.dueDate.getTime()
  if (isMoved || (parsed.data.isCompleted === false && existing.isCompleted)) {
    updateData.reminderSent = false
  }

  const deadline = await auth.db.applicationDeadline.update({
    where: { id: deadlineId },
    data: updateData,
  })

  await createAuditLog({
    action: AuditAction.UPDATE,
    entityType: "application",
    entityId: applicationId,
    payload: { change: "deadline_updated", deadlineId, ...parsed.data },
    userId: auth.user.id,
    workspaceId: auth.workspace.id,
    req,
  })

  return jsonSuccess({ deadline })
}, { requiredModule: "education" })

export const DELETE = withAuth(async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  if (!(await hasResourceActionForAuth(auth, "applications", "delete"))) {
    return forbidden("Missing permission: applications:delete")
  }

  const url = new URL(req.url)
  const deadlineId = url.searchParams.get("deadlineId")

  if (!deadlineId) return badRequest("Deadline ID required")

  const applicationId = params?.id
  if (!applicationId) return badRequest("Application ID required")

  const application = await auth.db.application.findFirst({
    where: { id: applicationId, workspaceId: auth.workspace.id },
  })
  if (!application) return notFound("Ariza topilmadi")

  const existing = await auth.db.applicationDeadline.findFirst({
    where: { id: deadlineId, applicationId },
  })
  if (!existing) return notFound("Muddat topilmadi")

  await auth.db.applicationDeadline.delete({
    where: { id: deadlineId },
  })
  await createAuditLog({
    action: AuditAction.UPDATE,
    entityType: "application",
    entityId: applicationId,
    payload: { change: "deadline_deleted", deadlineId, title: existing.title },
    userId: auth.user.id,
    workspaceId: auth.workspace.id,
    req,
  })

  return jsonSuccess({ success: true })
}, { requiredModule: "education" })
