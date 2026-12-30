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
  getCatalogInUseMessage,
  tuitionFeeSchema,
} from "@/lib/server/university-catalog"

const programUpdateSchema = z.object({
  name: z.string().trim().min(2).max(200).optional(),
  facultyId: z.string().cuid().optional().nullable(),
  degree: z.string().trim().min(1).max(120).optional(),
  language: z.string().trim().min(1).max(120).optional(),
  hasDiplomaThesis: z.boolean().optional(),
  durationYears: z.number().min(0.5).max(10).optional(),
  tuitionFee: tuitionFeeSchema,
  currency: z.string().trim().min(1).max(12).optional(),
  description: z.string().trim().max(4000).optional().nullable(),
  requirements: z.string().trim().max(4000).optional().nullable(),
  isActive: z.boolean().optional(),
})

type Params = { id: string; programId: string }

export const PATCH = withAuth(async (req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  if (!(await hasResourceActionForAuth(auth, "universities", "edit"))) {
    return forbidden("Missing permission: universities:edit")
  }

  const parsed = programUpdateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest(
      describeCatalogValidationError(parsed.error),
      parsed.error.flatten() as Record<string, unknown>
    )
  }
  if (parsed.data.currency && !isSupportedCurrencyInput(parsed.data.currency)) {
    return badRequest(UNSUPPORTED_CURRENCY_MESSAGE)
  }

  const program = await prisma.program.findFirst({
    where: {
      id: params?.programId,
      university: { workspaceId: auth.workspace.id, id: params?.id },
    },
  })
  if (!program) return notFound("Dastur topilmadi")

  if (parsed.data.facultyId) {
    const faculty = await prisma.faculty.findFirst({
      where: {
        id: parsed.data.facultyId,
        workspaceId: auth.workspace.id,
        universityId: params?.id,
      },
      select: { id: true },
    })
    if (!faculty) {
      return badRequest("Fakultet topilmadi")
    }
  }

  const nextName = parsed.data.name ?? program.name
  let nextDegree = program.degree
  if (parsed.data.degree) {
    try {
      nextDegree = await assertProgramDegreeExists(auth.workspace.id, parsed.data.degree)
    } catch (error) {
      if (error instanceof Error) {
        return badRequest(getProgramDegreeErrorMessage(error))
      }
      throw error
    }
  }
  const duplicateProgram = await prisma.program.findFirst({
    where: {
      workspaceId: auth.workspace.id,
      universityId: params!.id,
      id: { not: params!.programId },
      degree: nextDegree,
      name: {
        equals: nextName,
        mode: "insensitive",
      },
    },
    select: { id: true },
  })
  if (duplicateProgram) {
    return badRequest("Bu nom va darajadagi dastur allaqachon mavjud")
  }

  let updated
  try {
    const updateData = {
      ...parsed.data,
      degree: nextDegree,
      ...(parsed.data.currency ? { currency: normalizeCurrencyForStorage(parsed.data.currency) } : {}),
    }

    updated = await prisma.program.update({
      where: { id: params!.programId },
      data: updateData,
    })
  } catch (error) {
    if (error instanceof PrismaClientKnownRequestError && error.code === "P2002") {
      return badRequest("Bu nom va darajadagi dastur allaqachon mavjud")
    }
    throw error
  }

  await invalidateUniversitiesCache(auth.workspace.id)
  return jsonSuccess({ program: updated })
}, { requiredModule: "education" })

export const DELETE = withAuth(async (_req: NextRequest, auth: AuthenticatedContext, params?: Params) => {
  if (!(await hasResourceActionForAuth(auth, "universities", "delete"))) {
    return forbidden("Missing permission: universities:delete")
  }

  const program = await prisma.program.findFirst({
    where: {
      id: params?.programId,
      university: { workspaceId: auth.workspace.id, id: params?.id },
    },
    select: { id: true },
  })
  if (!program) return notFound("Dastur topilmadi")

  const inUse = await getCatalogInUseMessage(prisma, auth.workspace.id, "Dasturni", {
    programId: { in: [program.id] },
  })
  if (inUse) return badRequest(inUse)

  await prisma.program.delete({ where: { id: params!.programId } })
  await invalidateUniversitiesCache(auth.workspace.id)
  return jsonSuccess({ success: true })
}, { requiredModule: "education" })
