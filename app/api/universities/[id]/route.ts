import { PrismaClientKnownRequestError } from "@prisma/client/runtime/client"
import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { invalidateUniversitiesCache } from "@/lib/server/cache/workspace-cache"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import {
  CustomFieldValidationError,
  assertRequiredCustomFields,
  getCustomFieldValidationMessage,
  upsertCustomFieldValues,
} from "@/lib/server/custom-fields"
import { prisma } from "@/lib/server/db"
import { hasAnyResourceActionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { badRequest, forbidden, jsonSuccess, notFound } from "@/lib/server/responses"
import { UNIVERSITY_PICKER_PERMISSIONS, serializeUniversityWithMetrics } from "@/lib/server/universities"
import { catalogUrlSchema, describeCatalogValidationError, getCatalogInUseMessage } from "@/lib/server/university-catalog"
import { customFieldValueSchema } from "@/lib/validations/schemas"
import { UNIVERSITY_SERVICE_TYPE_KEY } from "@/lib/service-types"
import { CustomFieldEntityType } from "@/lib/shared/prisma-enums"

const universityUpdateSchema = z.object({
  name: z.string().trim().min(2).max(200).optional(),
  country: z.string().trim().min(2).max(120).optional(),
  city: z.string().trim().min(2).max(120).optional(),
  website: catalogUrlSchema,
  logoUrl: catalogUrlSchema,
  brochurePdfUrl: catalogUrlSchema,
  brochurePdfFileName: z.string().trim().max(255).optional().nullable(),
  brochurePdfSizeBytes: z.number().int().min(0).max(10 * 1024 * 1024).optional().nullable(),
  description: z.string().trim().max(4000).optional().nullable(),
  isActive: z.boolean().optional(),
  customFields: z.array(customFieldValueSchema).optional(),
})

type Params = { id: string }

export const GET = withAuth(async (_req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  if (!(await hasResourceActionForAuth(auth, "universities", "view"))) {
    if (!(await hasAnyResourceActionForAuth(auth, UNIVERSITY_PICKER_PERMISSIONS))) {
      return forbidden("Missing permission: universities:view")
    }
    const option = await prisma.university.findFirst({
      where: { id: params?.id, workspaceId: auth.workspace.id },
      select: {
        id: true,
        name: true,
        faculties: { select: { id: true, name: true }, orderBy: { name: "asc" } },
        programs: {
          where: { isActive: true },
          select: { id: true, name: true, degree: true, facultyId: true },
          orderBy: { name: "asc" },
        },
      },
    })
    return option ? jsonSuccess({ university: option }) : notFound("Universitet topilmadi")
  }

  const url = new URL(_req.url)
  const preferenceMode = url.searchParams.get("preferenceMode") === "true"

  const university = await serializeUniversityWithMetrics(auth.workspace.id, () =>
    prisma.university.findFirst({
      where: { id: params?.id, workspaceId: auth.workspace.id },
      include: {
        faculties: { orderBy: { name: "asc" } },
        programs: {
          ...(preferenceMode ? { where: { isActive: true } } : {}),
          include: { faculty: true },
          orderBy: [{ name: "asc" }],
        },
      },
    })
  )

  if (!university) {
    return notFound("Universitet topilmadi")
  }

  return jsonSuccess({ university })
}, { requiredModule: "education" })

export const PATCH = withAuth(async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  if (!(await hasResourceActionForAuth(auth, "universities", "edit"))) {
    return forbidden("Missing permission: universities:edit")
  }

  const parsed = universityUpdateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest(
      describeCatalogValidationError(parsed.error),
      parsed.error.flatten() as Record<string, unknown>
    )
  }

  const workspaceId = auth.workspace.id
  const universityId = params?.id
  const existing = await prisma.university.findFirst({
    where: { id: universityId, workspaceId },
    select: { id: true, name: true },
  })
  if (!existing) {
    return notFound("Universitet topilmadi")
  }

  if (parsed.data.name && parsed.data.name !== existing.name) {
    const duplicate = await prisma.university.findFirst({
      where: {
        workspaceId,
        id: { not: universityId },
        name: {
          equals: parsed.data.name,
          mode: "insensitive",
        },
      },
      select: { id: true },
    })
    if (duplicate) {
      return badRequest("Bu nomdagi universitet allaqachon mavjud")
    }
  }

  try {
    await assertRequiredCustomFields({
      workspaceId,
      entityType: CustomFieldEntityType.university,
      entityId: universityId,
      values: parsed.data.customFields ?? [],
      serviceTypeKey: UNIVERSITY_SERVICE_TYPE_KEY,
    })

    await prisma.$transaction(async (tx: TransactionClient) => {
      const { customFields, ...updateData } = parsed.data

      if (Object.keys(updateData).length > 0) {
        await tx.university.update({
          where: { id: universityId },
          data: updateData,
        })
      }

      if (customFields) {
        await upsertCustomFieldValues({
          db: tx,
          workspaceId,
          entityType: CustomFieldEntityType.university,
          entityId: universityId!,
          values: customFields,
          serviceTypeKey: UNIVERSITY_SERVICE_TYPE_KEY,
        })
      }
    })
  } catch (error) {
    if (error instanceof CustomFieldValidationError) {
      return badRequest(getCustomFieldValidationMessage(error))
    }
    if (error instanceof PrismaClientKnownRequestError && error.code === "P2002") {
      return badRequest("Bu nomdagi universitet allaqachon mavjud")
    }
    throw error
  }

  await invalidateUniversitiesCache(workspaceId)
  const university = await serializeUniversityWithMetrics(workspaceId, () =>
    prisma.university.findFirst({
      where: { id: universityId, workspaceId },
      include: {
        faculties: { orderBy: { name: "asc" } },
        programs: {
          include: { faculty: true },
          orderBy: [{ name: "asc" }],
        },
      },
    })
  )

  if (!university) {
    return notFound("Universitet topilmadi")
  }

  return jsonSuccess({ university })
}, { requiredModule: "education" })

export const DELETE = withAuth(async (_req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  if (!(await hasResourceActionForAuth(auth, "universities", "delete"))) {
    return forbidden("Missing permission: universities:delete")
  }

  const workspaceId = auth.workspace.id
  const university = await prisma.university.findFirst({
    where: { id: params?.id, workspaceId },
    select: { id: true },
  })

  if (!university) {
    return notFound("Universitet topilmadi")
  }

  const inUse = await getCatalogInUseMessage(prisma, workspaceId, "Universitetni", {
    universityId: university.id,
  })
  if (inUse) return badRequest(inUse)

  await prisma.$transaction([
    prisma.customFieldValue.deleteMany({
      where: {
        workspaceId,
        entityType: CustomFieldEntityType.university,
        entityId: university.id,
      },
    }),
    prisma.university.delete({ where: { id: university.id } }),
  ])
  await invalidateUniversitiesCache(workspaceId)

  return jsonSuccess({ success: true })
}, { requiredModule: "education" })
