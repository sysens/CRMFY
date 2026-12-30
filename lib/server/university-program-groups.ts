import { Prisma } from "@prisma/client"
import { z } from "zod"

import { isSupportedCurrencyInput, normalizeCurrencyForStorage } from "@/lib/currency"

import { prisma } from "./db"
import type { TransactionClient } from "./db/transaction-client"
import { assertProgramDegreeExists } from "./program-degrees"
import { UNSUPPORTED_CURRENCY_MESSAGE, getCatalogInUseMessage, tuitionFeeSchema } from "./university-catalog"

type DbClient = Prisma.TransactionClient | typeof prisma

interface ProgramGroupSourceRow {
  id: string
  degree: string
}

const IN_USE_ERROR_PREFIX = "program_group_program_in_use:"

export const programGroupPayloadSchema = z.object({
  name: z.string().trim().min(2).max(200),
  facultyId: z.string().cuid().optional().nullable(),
  degrees: z.array(z.string().trim().min(1).max(120)).min(1).max(16),
  language: z.string().trim().min(1).max(120).default("Turkish"),
  hasDiplomaThesis: z.boolean().optional().default(false),
  durationYears: z.number().min(0.5).max(10).default(4),
  tuitionFee: tuitionFeeSchema,
  currency: z.string().trim().min(1).max(12).default("USD"),
  description: z.string().trim().max(4000).optional().nullable(),
  requirements: z.string().trim().max(4000).optional().nullable(),
  isActive: z.boolean().optional().default(true),
})

export const programGroupUpdateSchema = programGroupPayloadSchema.extend({
  sourceProgramIds: z.array(z.string().cuid()).min(1),
})

export const programGroupDeleteSchema = z.object({
  sourceProgramIds: z.array(z.string().cuid()).min(1),
})

export type ProgramGroupPayloadInput = z.infer<typeof programGroupPayloadSchema>
export type ProgramGroupUpdateInput = z.infer<typeof programGroupUpdateSchema>
export type ProgramGroupDeleteInput = z.infer<typeof programGroupDeleteSchema>

function normalizeDegreeKey(value: string): string {
  return value.trim().toLocaleLowerCase()
}

function normalizeProgramName(value: string): string {
  return value.trim().replace(/\s+/g, " ")
}

function getCommonProgramData(payload: ProgramGroupPayloadInput) {
  return {
    name: normalizeProgramName(payload.name),
    facultyId: payload.facultyId ?? null,
    language: payload.language.trim() || "Turkish",
    hasDiplomaThesis: payload.hasDiplomaThesis ?? false,
    durationYears: payload.durationYears,
    tuitionFee: payload.tuitionFee ?? null,
    currency: normalizeCurrencyForStorage(payload.currency),
    description: payload.description?.trim() || null,
    requirements: payload.requirements?.trim() || null,
    isActive: payload.isActive ?? true,
  }
}

async function assertSupportedCurrency(currency: string): Promise<void> {
  if (!isSupportedCurrencyInput(currency)) {
    throw new Error("program_group_unsupported_currency")
  }
}

async function assertFacultyBelongsToUniversity(params: {
  db: DbClient
  workspaceId: string
  universityId: string
  facultyId: string | null | undefined
}): Promise<void> {
  if (!params.facultyId) {
    return
  }

  const faculty = await params.db.faculty.findFirst({
    where: {
      id: params.facultyId,
      workspaceId: params.workspaceId,
      universityId: params.universityId,
    },
    select: { id: true },
  })

  if (!faculty) {
    throw new Error("program_group_faculty_not_found")
  }
}

async function canonicalizeDegrees(
  workspaceId: string,
  degrees: string[],
  db: DbClient
): Promise<string[]> {
  const canonicalDegrees: string[] = []
  const seen = new Set<string>()

  for (const degree of degrees) {
    const canonicalDegree = await assertProgramDegreeExists(workspaceId, degree, db)
    const normalizedKey = normalizeDegreeKey(canonicalDegree)
    if (seen.has(normalizedKey)) {
      continue
    }

    seen.add(normalizedKey)
    canonicalDegrees.push(canonicalDegree)
  }

  if (canonicalDegrees.length === 0) {
    throw new Error("program_group_degree_required")
  }

  return canonicalDegrees
}

async function assertNoDuplicatePrograms(params: {
  db: DbClient
  workspaceId: string
  universityId: string
  name: string
  degrees: string[]
  excludeProgramIds?: string[]
}): Promise<void> {
  const conflicts = await params.db.program.findMany({
    where: {
      workspaceId: params.workspaceId,
      universityId: params.universityId,
      ...(params.excludeProgramIds && params.excludeProgramIds.length > 0
        ? { id: { notIn: params.excludeProgramIds } }
        : {}),
      OR: params.degrees.map((degree) => ({
        degree,
        name: {
          equals: params.name,
          mode: "insensitive",
        },
      })),
    },
    select: {
      id: true,
      name: true,
      degree: true,
    },
  })

  if (conflicts.length > 0) {
    throw new Error("program_group_duplicate")
  }
}

async function assertProgramsNotInUse(
  db: TransactionClient,
  workspaceId: string,
  programs: ProgramGroupSourceRow[]
): Promise<void> {
  if (programs.length === 0) return

  const inUse = await getCatalogInUseMessage(
    db,
    workspaceId,
    `Dasturni (${programs.map((program) => program.degree).join(", ")})`,
    { programId: { in: programs.map((program) => program.id) } }
  )
  if (inUse) {
    throw new Error(`${IN_USE_ERROR_PREFIX}${inUse}`)
  }
}

export async function createProgramGroup(params: {
  workspaceId: string
  universityId: string
  payload: ProgramGroupPayloadInput
}) {
  return prisma.$transaction(async (tx: TransactionClient) => {
    await assertSupportedCurrency(params.payload.currency)
    await assertFacultyBelongsToUniversity({
      db: tx,
      workspaceId: params.workspaceId,
      universityId: params.universityId,
      facultyId: params.payload.facultyId,
    })

    const degrees = await canonicalizeDegrees(
      params.workspaceId,
      params.payload.degrees,
      tx
    )
    const commonProgramData = getCommonProgramData(params.payload)

    await assertNoDuplicatePrograms({
      db: tx,
      workspaceId: params.workspaceId,
      universityId: params.universityId,
      name: commonProgramData.name,
      degrees,
    })

    const createdPrograms = await Promise.all(
      degrees.map((degree) =>
        tx.program.create({
          data: {
            workspaceId: params.workspaceId,
            universityId: params.universityId,
            ...commonProgramData,
            degree,
          },
          select: {
            id: true,
            degree: true,
          },
        })
      )
    )

    return createdPrograms
  })
}

export async function updateProgramGroup(params: {
  workspaceId: string
  universityId: string
  representativeProgramId: string
  payload: ProgramGroupUpdateInput
}) {
  return prisma.$transaction(async (tx: TransactionClient) => {
    await assertSupportedCurrency(params.payload.currency)
    await assertFacultyBelongsToUniversity({
      db: tx,
      workspaceId: params.workspaceId,
      universityId: params.universityId,
      facultyId: params.payload.facultyId,
    })

    const sourceProgramIds = Array.from(new Set(params.payload.sourceProgramIds))
    if (!sourceProgramIds.includes(params.representativeProgramId)) {
      throw new Error("program_group_invalid_source")
    }

    const sourcePrograms: ProgramGroupSourceRow[] = await tx.program.findMany({
      where: {
        id: { in: sourceProgramIds },
        workspaceId: params.workspaceId,
        universityId: params.universityId,
        university: {
          workspaceId: params.workspaceId,
        },
      },
      select: { id: true, degree: true },
    })

    if (sourcePrograms.length !== sourceProgramIds.length) {
      throw new Error("program_group_not_found")
    }

    const degrees = await canonicalizeDegrees(
      params.workspaceId,
      params.payload.degrees,
      tx
    )
    const commonProgramData = getCommonProgramData(params.payload)

    await assertNoDuplicatePrograms({
      db: tx,
      workspaceId: params.workspaceId,
      universityId: params.universityId,
      name: commonProgramData.name,
      degrees,
      excludeProgramIds: sourceProgramIds,
    })

    const existingByDegree = new Map(
      sourcePrograms.map((program: ProgramGroupSourceRow) => [
        normalizeDegreeKey(program.degree),
        program,
      ])
    )
    const nextDegreeKeys = new Set(degrees.map(normalizeDegreeKey))
    const removedPrograms = sourcePrograms.filter(
      (program: ProgramGroupSourceRow) => !nextDegreeKeys.has(normalizeDegreeKey(program.degree))
    )

    await assertProgramsNotInUse(tx, params.workspaceId, removedPrograms)

    const savedPrograms = await Promise.all(
      degrees.map((degree) => {
        const existingProgram = existingByDegree.get(normalizeDegreeKey(degree))
        if (existingProgram) {
          return tx.program.update({
            where: { id: existingProgram.id },
            data: {
              ...commonProgramData,
              degree,
            },
            select: {
              id: true,
              degree: true,
            },
          })
        }

        return tx.program.create({
          data: {
            workspaceId: params.workspaceId,
            universityId: params.universityId,
            ...commonProgramData,
            degree,
          },
          select: {
            id: true,
            degree: true,
          },
        })
      })
    )

    if (removedPrograms.length > 0) {
      await tx.program.deleteMany({
        where: {
          id: {
            in: removedPrograms.map((program: ProgramGroupSourceRow) => program.id),
          },
        },
      })
    }

    return savedPrograms
  })
}

export async function deleteProgramGroup(params: {
  workspaceId: string
  universityId: string
  representativeProgramId: string
  payload: ProgramGroupDeleteInput
}) {
  return prisma.$transaction(async (tx: TransactionClient) => {
    const sourceProgramIds = Array.from(new Set(params.payload.sourceProgramIds))
    if (!sourceProgramIds.includes(params.representativeProgramId)) {
      throw new Error("program_group_invalid_source")
    }

    const sourcePrograms: ProgramGroupSourceRow[] = await tx.program.findMany({
      where: {
        id: { in: sourceProgramIds },
        workspaceId: params.workspaceId,
        universityId: params.universityId,
        university: {
          workspaceId: params.workspaceId,
        },
      },
      select: { id: true, degree: true },
    })

    if (sourcePrograms.length !== sourceProgramIds.length) {
      throw new Error("program_group_not_found")
    }

    await assertProgramsNotInUse(tx, params.workspaceId, sourcePrograms)

    await tx.program.deleteMany({
      where: {
        id: {
          in: sourceProgramIds,
        },
      },
    })
  })
}

export function getProgramGroupErrorMessage(error: Error): string {
  if (error.message.startsWith(IN_USE_ERROR_PREFIX)) {
    return error.message.slice(IN_USE_ERROR_PREFIX.length)
  }

  switch (error.message) {
    case "program_group_unsupported_currency":
      return UNSUPPORTED_CURRENCY_MESSAGE
    case "program_group_faculty_not_found":
      return "Fakultet topilmadi"
    case "program_group_degree_required":
      return "Kamida bitta daraja tanlang"
    case "program_group_duplicate":
      return "Bu nom va darajadagi dastur allaqachon mavjud"
    case "program_group_not_found":
      return "Dastur topilmadi"
    case "program_group_invalid_source":
      return "Dasturlar ro'yxati eskirgan, sahifani yangilang"
    default:
      return "Dasturni saqlashda xatolik yuz berdi"
  }
}
