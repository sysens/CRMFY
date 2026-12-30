import { NextRequest } from "next/server"
import { z } from "zod"
import { PrismaClientKnownRequestError } from "@prisma/client/runtime/client"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { prisma } from "@/lib/server/db"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { forbidden, jsonSuccess, badRequest, notFound } from "@/lib/server/responses"
import { invalidateUniversitiesCache } from "@/lib/server/cache/workspace-cache"
import { isSupportedCurrencyInput, normalizeCurrencyForStorage } from "@/lib/currency"
import { assertProgramDegreeExists, getProgramDegreeErrorMessage } from "@/lib/server/program-degrees"
import {
  UNSUPPORTED_CURRENCY_MESSAGE,
  describeCatalogValidationError,
  tuitionFeeSchema,
} from "@/lib/server/university-catalog"

const programCreateSchema = z.object({
  name: z.string().trim().min(2).max(200),
  facultyId: z.string().cuid().optional().nullable(),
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

type Params = { id: string }

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  if (!(await hasResourceActionForAuth(auth, "universities", "view"))) {
    return forbidden("Missing permission: universities:view")
  }
  const universityId = params?.id
  if (!universityId) return badRequest("Universitet tanlanmagan")

  const university = await prisma.university.findFirst({
    where: { id: universityId, workspaceId: auth.workspace.id },
  })
  if (!university) return notFound("Universitet topilmadi")

  const programs = await prisma.program.findMany({
    where: { workspaceId: auth.workspace.id, universityId },
    include: { faculty: true },
    orderBy: { name: "asc" },
  })

  return jsonSuccess({ programs })
}, { requiredModule: "education" })

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  if (!(await hasResourceActionForAuth(auth, "universities", "edit"))) {
    return forbidden("Missing permission: universities:edit")
  }

  const universityId = params?.id
  if (!universityId) return badRequest("Universitet tanlanmagan")

  const parsed = programCreateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest(
      describeCatalogValidationError(parsed.error),
      parsed.error.flatten() as Record<string, unknown>
    )
  }
  if (!isSupportedCurrencyInput(parsed.data.currency)) {
    return badRequest(UNSUPPORTED_CURRENCY_MESSAGE)
  }

  let canonicalDegree: string
  try {
    canonicalDegree = await assertProgramDegreeExists(auth.workspace.id, parsed.data.degree)
  } catch (error) {
    if (error instanceof Error) {
      return badRequest(getProgramDegreeErrorMessage(error))
    }
    throw error
  }

  const university = await prisma.university.findFirst({
    where: { id: universityId, workspaceId: auth.workspace.id },
  })
  if (!university) return notFound("Universitet topilmadi")

  if (parsed.data.facultyId) {
    const faculty = await prisma.faculty.findFirst({
      where: {
        id: parsed.data.facultyId,
        workspaceId: auth.workspace.id,
        universityId,
      },
      select: { id: true },
    })
    if (!faculty) {
      return badRequest("Fakultet topilmadi")
    }
  }

  const existingProgram = await prisma.program.findFirst({
    where: {
      workspaceId: auth.workspace.id,
      universityId,
      degree: canonicalDegree,
      name: {
        equals: parsed.data.name,
        mode: "insensitive",
      },
    },
    select: { id: true },
  })
  if (existingProgram) {
    return badRequest("Bu nom va darajadagi dastur allaqachon mavjud")
  }

  let program
  try {
    program = await prisma.program.create({
      data: {
        workspaceId: auth.workspace.id,
        universityId,
        facultyId: parsed.data.facultyId ?? null,
        name: parsed.data.name,
        degree: canonicalDegree,
        language: parsed.data.language,
        hasDiplomaThesis: parsed.data.hasDiplomaThesis ?? false,
        durationYears: parsed.data.durationYears,
        tuitionFee: parsed.data.tuitionFee ?? null,
        currency: normalizeCurrencyForStorage(parsed.data.currency),
        description: parsed.data.description ?? null,
        requirements: parsed.data.requirements ?? null,
        isActive: parsed.data.isActive ?? true,
      },
    })
  } catch (error) {
    if (error instanceof PrismaClientKnownRequestError && error.code === "P2002") {
      return badRequest("Bu nom va darajadagi dastur allaqachon mavjud")
    }
    throw error
  }

  await invalidateUniversitiesCache(auth.workspace.id)
  return jsonSuccess({ program }, 201)
}, { requiredModule: "education" })
