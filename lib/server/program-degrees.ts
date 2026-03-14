import { type Prisma } from "@prisma/client"

import {
  DEFAULT_PROGRAM_DEGREE_NAMES,
  normalizeProgramDegreeName,
} from "@/lib/program-degrees"

import { prisma } from "./db"
import type { TransactionClient } from "./db/transaction-client"

type DbClient = Prisma.TransactionClient | typeof prisma

export interface ProgramDegreeOptionRecord {
  id: string
  name: string
  order: number
}

interface ProgramIdentityRow {
  id: string
  universityId: string
  name: string
}

function buildDuplicateProgramDegreeError(name: string): Error {
  return new Error(`program_degree_duplicate:${name}`)
}

async function ensureWorkspaceProgramDegrees(
  workspaceId: string,
  db: DbClient = prisma
): Promise<void> {
  const existing = await db.programDegreeOption.findMany({
    where: { workspaceId },
    select: { id: true, name: true },
  })

  if (existing.length > 0) {
    return
  }

  for (const [index, defaultName] of DEFAULT_PROGRAM_DEGREE_NAMES.entries()) {
    await db.programDegreeOption.create({
      data: {
        workspaceId,
        name: defaultName,
        order: index + 1,
      },
    })
  }
}

export async function listProgramDegrees(
  workspaceId: string,
  db: DbClient = prisma
): Promise<ProgramDegreeOptionRecord[]> {
  await ensureWorkspaceProgramDegrees(workspaceId, db)

  return db.programDegreeOption.findMany({
    where: { workspaceId },
    select: {
      id: true,
      name: true,
      order: true,
    },
    orderBy: [{ order: "asc" }, { name: "asc" }],
  })
}

export async function assertProgramDegreeExists(
  workspaceId: string,
  degreeName: string,
  db: DbClient = prisma
): Promise<string> {
  await ensureWorkspaceProgramDegrees(workspaceId, db)

  const normalizedName = normalizeProgramDegreeName(degreeName)
  if (!normalizedName) {
    throw new Error("program_degree_required")
  }

  const degree = await db.programDegreeOption.findFirst({
    where: {
      workspaceId,
      name: {
        equals: normalizedName,
        mode: "insensitive",
      },
    },
    select: { name: true },
  })

  if (!degree) {
    throw new Error("program_degree_not_found")
  }

  return degree.name
}

export async function createProgramDegree(params: {
  workspaceId: string
  name: string
}): Promise<ProgramDegreeOptionRecord> {
  const normalizedName = normalizeProgramDegreeName(params.name)
  if (!normalizedName) {
    throw new Error("program_degree_required")
  }

  return prisma.$transaction(async (tx: TransactionClient) => {
    await ensureWorkspaceProgramDegrees(params.workspaceId, tx)

    const existing = await tx.programDegreeOption.findFirst({
      where: {
        workspaceId: params.workspaceId,
        name: {
          equals: normalizedName,
          mode: "insensitive",
        },
      },
      select: { id: true },
    })

    if (existing) {
      throw buildDuplicateProgramDegreeError(normalizedName)
    }

    const maxOrder = await tx.programDegreeOption.aggregate({
      where: { workspaceId: params.workspaceId },
      _max: { order: true },
    })

    return tx.programDegreeOption.create({
      data: {
        workspaceId: params.workspaceId,
        name: normalizedName,
        order: (maxOrder._max.order ?? 0) + 1,
      },
      select: {
        id: true,
        name: true,
        order: true,
      },
    })
  })
}

export async function updateProgramDegree(params: {
  workspaceId: string
  degreeId: string
  name: string
}): Promise<ProgramDegreeOptionRecord> {
  const normalizedName = normalizeProgramDegreeName(params.name)
  if (!normalizedName) {
    throw new Error("program_degree_required")
  }

  return prisma.$transaction(async (tx: TransactionClient) => {
    await ensureWorkspaceProgramDegrees(params.workspaceId, tx)

    const current = await tx.programDegreeOption.findFirst({
      where: {
        workspaceId: params.workspaceId,
        OR: [
          { id: params.degreeId },
          {
            name: {
              equals: normalizeProgramDegreeName(params.degreeId),
              mode: "insensitive",
            },
          },
        ],
      },
      select: {
        id: true,
        name: true,
        order: true,
      },
    })

    if (!current) {
      throw new Error("program_degree_not_found")
    }

    const duplicate = await tx.programDegreeOption.findFirst({
      where: {
        workspaceId: params.workspaceId,
        id: { not: params.degreeId },
        name: {
          equals: normalizedName,
          mode: "insensitive",
        },
      },
      select: { id: true },
    })

    if (duplicate) {
      throw buildDuplicateProgramDegreeError(normalizedName)
    }

    if (current.name !== normalizedName) {
      const programsUsingCurrentDegree = (await tx.program.findMany({
        where: {
          degree: current.name,
          university: {
            workspaceId: params.workspaceId,
          },
        },
        select: {
          id: true,
          universityId: true,
          name: true,
        },
      })) as ProgramIdentityRow[]

      if (programsUsingCurrentDegree.length > 0) {
        const duplicateProgram = await tx.program.findFirst({
          where: {
            university: {
              workspaceId: params.workspaceId,
            },
            degree: normalizedName,
            OR: programsUsingCurrentDegree.map((program: ProgramIdentityRow) => ({
              universityId: program.universityId,
              name: program.name,
            })),
          },
          select: { id: true },
        })

        if (duplicateProgram) {
          throw new Error("program_degree_conflict")
        }

        await tx.program.updateMany({
          where: {
            degree: current.name,
            university: {
              workspaceId: params.workspaceId,
            },
          },
          data: {
            degree: normalizedName,
          },
        })
      }
    }

    return tx.programDegreeOption.update({
      where: { id: current.id },
      data: {
        name: normalizedName,
      },
      select: {
        id: true,
        name: true,
        order: true,
      },
    })
  })
}

export async function deleteProgramDegree(params: {
  workspaceId: string
  degreeId: string
}): Promise<{ id: string; linkedProgramCount: number }> {
  return prisma.$transaction(async (tx: TransactionClient) => {
    await ensureWorkspaceProgramDegrees(params.workspaceId, tx)

    const current = await tx.programDegreeOption.findFirst({
      where: {
        workspaceId: params.workspaceId,
        OR: [
          { id: params.degreeId },
          {
            name: {
              equals: normalizeProgramDegreeName(params.degreeId),
              mode: "insensitive",
            },
          },
        ],
      },
      select: {
        id: true,
        name: true,
      },
    })

    if (!current) {
      throw new Error("program_degree_not_found")
    }

    const linkedProgramCount = await tx.program.count({
      where: {
        degree: current.name,
        university: {
          workspaceId: params.workspaceId,
        },
      },
    })

    if (linkedProgramCount > 0) {
      throw new Error("program_degree_in_use")
    }

    await tx.programDegreeOption.delete({
      where: { id: current.id },
    })

    return {
      id: current.id,
      linkedProgramCount,
    }
  })
}

export function getProgramDegreeErrorMessage(error: Error): string {
  switch (error.message.split(":")[0]) {
    case "program_degree_required":
      return "Daraja nomini kiriting"
    case "program_degree_not_found":
      return "Tanlangan daraja topilmadi"
    case "program_degree_duplicate":
      return "Bu nomdagi daraja allaqachon mavjud"
    case "program_degree_in_use":
      return "Bu daraja dasturlarga bog'langan, avval dasturlarni yangilang"
    case "program_degree_conflict":
      return "Daraja nomini o'zgartirish dastur dublikatiga olib keladi"
    default:
      return "Daraja bilan ishlashda xatolik yuz berdi"
  }
}
