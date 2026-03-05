import { ProgramDegree, CustomFieldEntityType } from "@prisma/client"
import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { invalidateUniversitiesCache, getCachedUniversities } from "@/lib/server/cached-queries"
import {
  CustomFieldValidationError,
  assertRequiredCustomFields,
  getCustomFieldValidationMessage,
  upsertCustomFieldValues,
} from "@/lib/server/custom-fields"
import { prisma } from "@/lib/server/db"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { badRequest, forbidden, jsonSuccess, notFound } from "@/lib/server/responses"
import { serializeUniversityListWithMetrics, serializeUniversityWithMetrics } from "@/lib/server/universities"
import { customFieldValueSchema } from "@/lib/validations/schemas"
import { UNIVERSITY_SERVICE_TYPE_KEY } from "@/lib/service-types"

const facultyInputSchema = z.union([
  z.string().trim().min(2).max(200),
  z.object({
    name: z.string().trim().min(2).max(200),
  }),
])

const programInputSchema = z.object({
  name: z.string().trim().min(2).max(200),
  facultyName: z.string().trim().min(2).max(200).optional(),
  degree: z.nativeEnum(ProgramDegree),
  language: z.string().trim().min(1).max(120).default("Turkish"),
  durationYears: z.number().int().min(1).max(10).default(4),
  tuitionFee: z.number().int().min(0).optional().nullable(),
  currency: z.string().trim().min(1).max(12).default("USD"),
  description: z.string().trim().max(4000).optional().nullable(),
  requirements: z.string().trim().max(4000).optional().nullable(),
  isActive: z.boolean().optional().default(true),
})

const universityCreateSchema = z.object({
  name: z.string().trim().min(2).max(200),
  country: z.string().trim().min(2).max(120).default("Turkey"),
  city: z.string().trim().min(2).max(120).default("Istanbul"),
  website: z.string().url().optional().nullable(),
  logoUrl: z.string().url().optional().nullable(),
  description: z.string().trim().max(4000).optional().nullable(),
  isActive: z.boolean().optional().default(true),
  faculties: z.array(facultyInputSchema).optional().default([]),
  programs: z.array(programInputSchema).optional().default([]),
  customFields: z.array(customFieldValueSchema).optional().default([]),
})

function normalizeFacultyNames(
  faculties: Array<z.infer<typeof facultyInputSchema>>,
  programs: Array<z.infer<typeof programInputSchema>>
) {
  const names = new Set<string>()

  for (const faculty of faculties) {
    const name = typeof faculty === "string" ? faculty.trim() : faculty.name.trim()
    if (name) {
      names.add(name)
    }
  }

  for (const program of programs) {
    const facultyName = program.facultyName?.trim()
    if (facultyName) {
      names.add(facultyName)
    }
  }

  return Array.from(names).sort((left, right) => left.localeCompare(right))
}

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "universities", "view"))) {
    return forbidden("Missing permission: universities:view")
  }

  const url = new URL(req.url)
  const includeInactive = url.searchParams.get("includeInactive") === "true"

  const universities = includeInactive
    ? await prisma.university.findMany({
        where: { workspaceId: auth.workspace.id },
        include: {
          faculties: { orderBy: { name: "asc" } },
          programs: {
            include: { faculty: true },
            orderBy: [{ name: "asc" }],
          },
        },
        orderBy: { name: "asc" },
      })
    : await getCachedUniversities(auth.workspace.id)

  const serializedUniversities = await serializeUniversityListWithMetrics(
    auth.workspace.id,
    universities
  )

  return jsonSuccess({ universities: serializedUniversities })
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "universities", "create"))) {
    return forbidden("Missing permission: universities:create")
  }

  const parsed = universityCreateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Invalid body", parsed.error.flatten() as Record<string, unknown>)
  }

  const workspaceId = auth.workspace.id
  const body = parsed.data

  try {
    await assertRequiredCustomFields({
      workspaceId,
      entityType: CustomFieldEntityType.university,
      values: body.customFields,
      serviceTypeKey: UNIVERSITY_SERVICE_TYPE_KEY,
    })
  } catch (error) {
    if (error instanceof CustomFieldValidationError) {
      return badRequest(getCustomFieldValidationMessage(error))
    }
    throw error
  }

  let universityId: string | null = null

  try {
    await prisma.$transaction(async (tx) => {
      const existing = await tx.university.findUnique({
        where: {
          workspaceId_name: {
            workspaceId,
            name: body.name,
          },
        },
        select: { id: true },
      })
      if (existing) {
        throw new Error("duplicate_university_name")
      }

      const university = await tx.university.create({
        data: {
          workspaceId,
          name: body.name,
          country: body.country,
          city: body.city,
          website: body.website,
          logoUrl: body.logoUrl,
          description: body.description,
          isActive: body.isActive,
        },
        select: { id: true },
      })

      universityId = university.id

      const facultyNames = normalizeFacultyNames(body.faculties, body.programs)
      const facultyMap = new Map<string, string>()

      for (const facultyName of facultyNames) {
        const faculty = await tx.faculty.create({
          data: {
            universityId: university.id,
            name: facultyName,
          },
          select: { id: true, name: true },
        })
        facultyMap.set(faculty.name, faculty.id)
      }

      for (const program of body.programs) {
        await tx.program.create({
          data: {
            universityId: university.id,
            facultyId: program.facultyName ? facultyMap.get(program.facultyName.trim()) ?? null : null,
            name: program.name,
            degree: program.degree,
            language: program.language,
            durationYears: program.durationYears,
            tuitionFee: program.tuitionFee ?? null,
            currency: program.currency,
            description: program.description ?? null,
            requirements: program.requirements ?? null,
            isActive: program.isActive ?? true,
          },
        })
      }

      if (body.customFields.length > 0) {
        await upsertCustomFieldValues({
          db: tx,
          workspaceId,
          entityType: CustomFieldEntityType.university,
          entityId: university.id,
          values: body.customFields,
          serviceTypeKey: UNIVERSITY_SERVICE_TYPE_KEY,
        })
      }
    })
  } catch (error) {
    if (error instanceof Error && error.message === "duplicate_university_name") {
      return badRequest("University with this name already exists")
    }
    if (error instanceof CustomFieldValidationError) {
      return badRequest(getCustomFieldValidationMessage(error))
    }
    throw error
  }

  if (!universityId) {
    return badRequest("University could not be created")
  }

  await invalidateUniversitiesCache(workspaceId)
  const university = await serializeUniversityWithMetrics(workspaceId, () =>
    prisma.university.findFirst({
      where: { id: universityId!, workspaceId },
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
    return notFound("University not found")
  }

  return jsonSuccess({ university }, 201)
})
