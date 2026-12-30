import { PrismaClientKnownRequestError } from "@prisma/client/runtime/client"
import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { invalidateUniversitiesCache, getCachedUniversities } from "@/lib/server/cache/workspace-cache"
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
import {
  UNIVERSITY_PICKER_PERMISSIONS,
  serializeUniversityListWithMetrics,
  serializeUniversityWithMetrics,
} from "@/lib/server/universities"
import {
  UNSUPPORTED_CURRENCY_MESSAGE,
  catalogUrlSchema,
  describeCatalogValidationError,
  tuitionFeeSchema,
} from "@/lib/server/university-catalog"
import { customFieldValueSchema } from "@/lib/validations/schemas"
import { UNIVERSITY_SERVICE_TYPE_KEY } from "@/lib/service-types"
import { isSupportedCurrencyInput, normalizeCurrencyForStorage } from "@/lib/currency"
import { assertProgramDegreeExists, getProgramDegreeErrorMessage } from "@/lib/server/program-degrees"
import { normalizeProgramDegreeName } from "@/lib/program-degrees"
import { CustomFieldEntityType } from "@/lib/shared/prisma-enums"

const facultyInputSchema = z.union([
  z.string().trim().min(2).max(200),
  z.object({
    name: z.string().trim().min(2).max(200),
  }),
])

const programInputSchema = z.object({
  name: z.string().trim().min(2).max(200),
  facultyName: z.string().trim().min(2).max(200).optional().nullable(),
  degree: z.string().trim().min(1).max(120),
  language: z.string().trim().min(1).max(120).default("Turkish"),
  hasDiplomaThesis: z.boolean().optional().default(false),
  durationYears: z.number().min(0.5).max(10).default(4),
  tuitionFee: tuitionFeeSchema,
  currency: z.string().trim().min(1).max(12).default("USD"),
  description: z.string().trim().max(4000).optional().nullable(),
  requirements: z.string().trim().max(4000).optional().nullable(),
  isActive: z.boolean().optional().default(true),
})

const universityCreateSchema = z.object({
  name: z.string().trim().min(2).max(200),
  country: z.string().trim().min(2).max(120).default("Turkey"),
  city: z.string().trim().min(2).max(120).default("Istanbul"),
  website: catalogUrlSchema,
  logoUrl: catalogUrlSchema,
  brochurePdfUrl: catalogUrlSchema,
  brochurePdfFileName: z.string().trim().max(255).optional().nullable(),
  brochurePdfSizeBytes: z.number().int().min(0).max(10 * 1024 * 1024).optional().nullable(),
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
  const normalizedNames = new Map<string, string>()

  for (const faculty of faculties) {
    const name = typeof faculty === "string" ? faculty.trim() : faculty.name.trim()
    const key = name.toLocaleLowerCase()
    if (name && !normalizedNames.has(key)) {
      normalizedNames.set(key, name)
    }
  }

  for (const program of programs) {
    const facultyName = program.facultyName?.trim()
    const key = facultyName?.toLocaleLowerCase()
    if (facultyName && key && !normalizedNames.has(key)) {
      normalizedNames.set(key, facultyName)
    }
  }

  return Array.from(normalizedNames.values()).sort((left, right) => left.localeCompare(right))
}

function findDuplicateProgramInputs(programs: Array<z.infer<typeof programInputSchema>>): string[] {
  const seen = new Set<string>()
  const duplicates = new Set<string>()

  for (const program of programs) {
    const key = `${normalizeProgramDegreeName(program.degree).toLocaleLowerCase()}:${program.name.trim().toLocaleLowerCase()}`
    if (seen.has(key)) {
      duplicates.add(`${program.name.trim()} (${normalizeProgramDegreeName(program.degree)})`)
      continue
    }
    seen.add(key)
  }

  return Array.from(duplicates)
}

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "universities", "view"))) {
    if (!(await hasAnyResourceActionForAuth(auth, UNIVERSITY_PICKER_PERMISSIONS))) {
      return forbidden("Missing permission: universities:view")
    }
    const options = await getCachedUniversities(auth.workspace.id)
    return jsonSuccess({ universities: options.map(({ id, name }) => ({ id, name })) })
  }

  const url = new URL(req.url)
  const includeInactive = url.searchParams.get("includeInactive") === "true"
  const summaryOnly = url.searchParams.get("summary") === "true"

  const universities = includeInactive
    ? await prisma.university.findMany({
        where: { workspaceId: auth.workspace.id },
        include: summaryOnly
          ? {
              _count: {
                select: {
                  faculties: true,
                  programs: true,
                },
              },
            }
          : {
              faculties: { orderBy: { name: "asc" } },
              programs: {
                include: { faculty: true },
                orderBy: [{ name: "asc" }],
              },
            },
        orderBy: { name: "asc" },
      })
    : await getCachedUniversities(auth.workspace.id)

  const serializedUniversities = await serializeUniversityListWithMetrics<{ id: string }>(
    auth.workspace.id,
    universities
  )

  return jsonSuccess({ universities: serializedUniversities })
}, { requiredModule: "education" })

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "universities", "create"))) {
    return forbidden("Missing permission: universities:create")
  }

  const parsed = universityCreateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest(
      describeCatalogValidationError(parsed.error),
      parsed.error.flatten() as Record<string, unknown>
    )
  }

  const workspaceId = auth.workspace.id
  const body = parsed.data
  const duplicateProgramInputs = findDuplicateProgramInputs(body.programs)
  if (duplicateProgramInputs.length > 0) {
    return badRequest(`Bir xil dastur ikki marta kiritilgan: ${duplicateProgramInputs.join(", ")}`)
  }

  let normalizedPrograms: Array<z.infer<typeof programInputSchema>> = []
  try {
    normalizedPrograms = await Promise.all(
      body.programs.map(async (program) => ({
        ...program,
        degree: await assertProgramDegreeExists(workspaceId, program.degree),
      }))
    )
  } catch (error) {
    if (error instanceof Error) {
      return badRequest(getProgramDegreeErrorMessage(error))
    }
    throw error
  }

  for (const program of normalizedPrograms) {
    if (!isSupportedCurrencyInput(program.currency)) {
      return badRequest(`${program.name}: ${UNSUPPORTED_CURRENCY_MESSAGE}`)
    }
  }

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
    await prisma.$transaction(async (tx: TransactionClient) => {
      const existing = await tx.university.findFirst({
        where: {
          workspaceId,
          name: {
            equals: body.name,
            mode: "insensitive",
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
          brochurePdfUrl: body.brochurePdfUrl,
          brochurePdfFileName: body.brochurePdfFileName,
          brochurePdfSizeBytes: body.brochurePdfSizeBytes,
          description: body.description,
          isActive: body.isActive,
        },
        select: { id: true },
      })

      universityId = university.id

      const facultyNames = normalizeFacultyNames(body.faculties, normalizedPrograms)
      const facultyMap = new Map<string, string>()

      for (const facultyName of facultyNames) {
        const faculty = await tx.faculty.create({
          data: {
            workspaceId,
            universityId: university.id,
            name: facultyName,
          },
          select: { id: true, name: true },
        })
        facultyMap.set(faculty.name.toLocaleLowerCase(), faculty.id)
      }

      for (const program of normalizedPrograms) {
        await tx.program.create({
          data: {
            workspaceId,
            universityId: university.id,
            facultyId: program.facultyName ? facultyMap.get(program.facultyName.trim().toLocaleLowerCase()) ?? null : null,
            name: program.name,
            degree: program.degree,
            language: program.language,
            hasDiplomaThesis: program.hasDiplomaThesis ?? false,
            durationYears: program.durationYears,
            tuitionFee: program.tuitionFee ?? null,
            currency: normalizeCurrencyForStorage(program.currency),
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
      return badRequest("Bu nomdagi universitet allaqachon mavjud")
    }
    if (error instanceof CustomFieldValidationError) {
      return badRequest(getCustomFieldValidationMessage(error))
    }
    if (error instanceof PrismaClientKnownRequestError && error.code === "P2002") {
      return badRequest("Bu nomdagi universitet allaqachon mavjud")
    }
    throw error
  }

  if (!universityId) {
    return badRequest("Universitetni yaratib bo'lmadi")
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
    return notFound("Universitet topilmadi")
  }

  return jsonSuccess({ university }, 201)
}, { requiredModule: "education" })
