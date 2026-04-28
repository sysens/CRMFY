import { CustomFieldEntityType } from "@/lib/shared/prisma-enums"

import { prisma } from "./db"
import { normalizePublicFileUrl } from "./storage"
import {
  serializeEntitiesWithCustomFields,
  serializeEntityWithCustomFields,
} from "./serialization"

type UniversityEntity = { id: string }

export async function getUniversityUniqueStudentCounts(
  workspaceId: string,
  universityIds: string[]
) {
  if (universityIds.length === 0) {
    return new Map<string, number>()
  }

  const groupedRows = await prisma.application.groupBy({
    by: ["universityId", "contactId"],
    where: {
      workspaceId,
      universityId: { in: universityIds },
    },
  })

  const counts = new Map<string, number>()
  for (const row of groupedRows) {
    counts.set(row.universityId, (counts.get(row.universityId) ?? 0) + 1)
  }

  return counts
}

export async function getUniversityApplicationCounts(
  workspaceId: string,
  universityIds: string[]
) {
  if (universityIds.length === 0) {
    return new Map<string, number>()
  }

  const groupedRows = await prisma.application.groupBy({
    by: ["universityId"],
    where: {
      workspaceId,
      universityId: { in: universityIds },
    },
    _count: {
      _all: true,
    },
  })

  const counts = new Map<string, number>()
  for (const row of groupedRows) {
    counts.set(row.universityId, row._count._all)
  }

  return counts
}

export async function serializeUniversityListWithMetrics<T extends UniversityEntity>(
  workspaceId: string,
  universities: T[]
) {
  const [serializedUniversities, uniqueStudentCounts, applicationCounts] = await Promise.all([
    serializeEntitiesWithCustomFields(
      CustomFieldEntityType.university,
      workspaceId,
      universities
    ),
    getUniversityUniqueStudentCounts(
      workspaceId,
      universities.map((university) => university.id)
    ),
    getUniversityApplicationCounts(
      workspaceId,
      universities.map((university) => university.id)
    ),
  ])

  return serializedUniversities.map((university) => {
    const existingCount =
      typeof (university as { _count?: { applications?: number } })._count?.applications === "number"
        ? (university as { _count?: { applications?: number } })._count?.applications ?? 0
        : 0

    const applicationCount = applicationCounts.get(university.id) ?? existingCount

    return {
      ...university,
      logoUrl:
        "logoUrl" in university
          ? normalizePublicFileUrl(
              university.logoUrl as string | null | undefined
            )
          : null,
      brochurePdfUrl:
        "brochurePdfUrl" in university
          ? normalizePublicFileUrl(
              university.brochurePdfUrl as string | null | undefined
            )
          : null,
      _count: {
        ...((university as { _count?: Record<string, unknown> })._count ?? {}),
        applications: applicationCount,
      },
      uniqueStudentCount: uniqueStudentCounts.get(university.id) ?? 0,
    }
  })
}

export async function serializeUniversityWithMetrics<T extends UniversityEntity>(
  workspaceId: string,
  findUniversity: () => Promise<T | null>
) {
  const serializedUniversity = await serializeEntityWithCustomFields(
    CustomFieldEntityType.university,
    workspaceId,
    findUniversity
  )

  if (!serializedUniversity) {
    return null
  }

  const uniqueStudentCount = await prisma.application.groupBy({
    by: ["contactId"],
    where: {
      workspaceId,
      universityId: serializedUniversity.id,
    },
  })

  return {
    ...serializedUniversity,
    logoUrl:
      "logoUrl" in serializedUniversity
        ? normalizePublicFileUrl(
            serializedUniversity.logoUrl as string | null | undefined
          )
        : null,
    brochurePdfUrl:
      "brochurePdfUrl" in serializedUniversity
        ? normalizePublicFileUrl(
            serializedUniversity.brochurePdfUrl as string | null | undefined
          )
        : null,
    uniqueStudentCount: uniqueStudentCount.length,
  }
}
