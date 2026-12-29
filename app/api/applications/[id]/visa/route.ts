import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { jsonSuccess, badRequest, notFound, forbidden } from "@/lib/server/responses"
import { VisaAppStatus } from "@/lib/shared/prisma-enums"

type JsonPrimitive = string | number | boolean | null
type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue }

const visaCreateSchema = z.object({
  status: z.nativeEnum(VisaAppStatus).default(VisaAppStatus.NOT_STARTED),
  appointmentDate: z.string().datetime().optional().nullable(),
  appointmentTime: z.string().optional().nullable(),
  appointmentLocation: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
})

const visaUpdateSchema = z.object({
  status: z.nativeEnum(VisaAppStatus).optional(),
  appointmentDate: z.string().datetime().optional().nullable(),
  appointmentTime: z.string().optional().nullable(),
  appointmentLocation: z.string().optional().nullable(),
  visaNumber: z.string().optional().nullable(),
  visaValidFrom: z.string().datetime().optional().nullable(),
  visaValidTo: z.string().datetime().optional().nullable(),
  rejectionReason: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
})

const visaEventSchema = z.object({
  type: z.string().min(1),
  description: z.string().min(1),
  metadata: z.custom<Record<string, JsonValue> | undefined>((value) => {
    if (value === undefined) return true
    if (value === null || typeof value !== "object" || Array.isArray(value)) return false

    const isJsonValue = (candidate: JsonValue): boolean => {
      if (
        candidate === null ||
        typeof candidate === "string" ||
        typeof candidate === "number" ||
        typeof candidate === "boolean"
      ) {
        return true
      }

      if (Array.isArray(candidate)) {
        return candidate.every(isJsonValue)
      }

      return Object.values(candidate).every(isJsonValue)
    }

    return isJsonValue(value as Record<string, JsonValue>)
  }, "Invalid metadata payload").optional(),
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
  if (!application) return notFound("Application not found")

  const visaApplication = await auth.db.visaApplication.findFirst({
    where: { applicationId },
    include: {
      events: { orderBy: { createdAt: "desc" } },
    },
  })

  return jsonSuccess({ visaApplication })
}, { requiredModule: "education" })

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  if (!(await hasResourceActionForAuth(auth, "applications", "edit"))) {
    return forbidden("Missing permission: applications:edit")
  }

  const url = new URL(req.url)
  const action = url.searchParams.get("action")

  const applicationId = params?.id
  if (!applicationId) return badRequest("Application ID required")

  const application = await auth.db.application.findFirst({
    where: { id: applicationId, workspaceId: auth.workspace.id },
  })
  if (!application) return notFound("Application not found")

  if (action === "add-event") {
    const parsed = visaEventSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return badRequest("Invalid body", parsed.error.flatten() as Record<string, unknown>)
    }

    const visaApp = await auth.db.visaApplication.findFirst({
      where: { applicationId },
    })
    if (!visaApp) return notFound("Visa application not found")

    const event = await auth.db.visaEvent.create({
      data: {
        workspaceId: auth.workspace.id,
        visaApplicationId: visaApp.id,
        type: parsed.data.type,
        description: parsed.data.description,
        metadata: parsed.data.metadata ?? undefined,
      },
    })

    return jsonSuccess({ event }, 201)
  }

  const parsed = visaCreateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten() as Record<string, unknown>)
  }

  const existing = await auth.db.visaApplication.findFirst({
    where: { applicationId },
  })
  if (existing) return badRequest("Visa application already exists")

  const visaApplication = await auth.db.visaApplication.create({
    data: {
      workspaceId: auth.workspace.id,
      applicationId,
      status: parsed.data.status,
      appointmentDate: parsed.data.appointmentDate ? new Date(parsed.data.appointmentDate) : null,
      appointmentTime: parsed.data.appointmentTime,
      appointmentLocation: parsed.data.appointmentLocation,
      notes: parsed.data.notes,
    },
    include: { events: true },
  })

  return jsonSuccess({ visaApplication }, 201)
}, { requiredModule: "education" })

export const PATCH = withAuth(async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  if (!(await hasResourceActionForAuth(auth, "applications", "edit"))) {
    return forbidden("Missing permission: applications:edit")
  }

  const parsed = visaUpdateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten() as Record<string, unknown>)
  }

  const applicationId = params?.id
  if (!applicationId) return badRequest("Application ID required")

  const application = await auth.db.application.findFirst({
    where: { id: applicationId, workspaceId: auth.workspace.id },
  })
  if (!application) return notFound("Application not found")

  const existing = await auth.db.visaApplication.findFirst({
    where: { applicationId },
  })
  if (!existing) return notFound("Visa application not found")

  const updateData: Record<string, unknown> = {}

  if (parsed.data.status !== undefined) updateData.status = parsed.data.status
  if (parsed.data.appointmentDate !== undefined) {
    updateData.appointmentDate = parsed.data.appointmentDate ? new Date(parsed.data.appointmentDate) : null
  }
  if (parsed.data.appointmentTime !== undefined) updateData.appointmentTime = parsed.data.appointmentTime
  if (parsed.data.appointmentLocation !== undefined) updateData.appointmentLocation = parsed.data.appointmentLocation
  if (parsed.data.visaNumber !== undefined) updateData.visaNumber = parsed.data.visaNumber
  if (parsed.data.visaValidFrom !== undefined) {
    updateData.visaValidFrom = parsed.data.visaValidFrom ? new Date(parsed.data.visaValidFrom) : null
  }
  if (parsed.data.visaValidTo !== undefined) {
    updateData.visaValidTo = parsed.data.visaValidTo ? new Date(parsed.data.visaValidTo) : null
  }
  if (parsed.data.rejectionReason !== undefined) updateData.rejectionReason = parsed.data.rejectionReason
  if (parsed.data.notes !== undefined) updateData.notes = parsed.data.notes

  if (parsed.data.status === VisaAppStatus.SUBMITTED && !existing.submittedAt) {
    updateData.submittedAt = new Date()
  }
  if (parsed.data.status === VisaAppStatus.APPROVED || parsed.data.status === VisaAppStatus.REJECTED) {
    if (!existing.decisionDate) {
      updateData.decisionDate = new Date()
    }
  }

  const visaApplication = await auth.db.visaApplication.update({
    where: { id: existing.id },
    data: updateData,
    include: { events: { orderBy: { createdAt: "desc" } } },
  })

  return jsonSuccess({ visaApplication })
}, { requiredModule: "education" })
