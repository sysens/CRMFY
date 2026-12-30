import { CustomFieldEntityType } from "@/lib/shared/prisma-enums"

import { prisma } from "./db"
import { normalizePublicFileUrl } from "./storage"
import {
  serializeEntitiesWithCustomFields,
  serializeEntityWithCustomFields,
} from "./serialization"

type UniversityEntity = { id: string }

/** Lid, bitim, kontakt va ariza oynalaridagi universitet tanlovi uchun: katalog huquqi bo'lmasa ham nomlar kerak. */
export const UNIVERSITY_PICKER_PERMISSIONS = ["leads", "deals", "contacts", "applications"].flatMap((resource) =>
  ["view", "create", "edit"].map((action) => ({ resource, action }))
)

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
      contact: { deletedAt: null },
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
      contact: { deletedAt: null },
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
        applications: applicationCounts.get(university.id) ?? 0,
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

  const applicationsByStudent = await prisma.application.groupBy({
    by: ["contactId"],
    where: {
      workspaceId,
      contact: { deletedAt: null },
      universityId: serializedUniversity.id,
    },
    _count: {
      _all: true,
    },
  })

  return {
    ...serializedUniversity,
    _count: {
      ...((serializedUniversity as { _count?: Record<string, unknown> })._count ?? {}),
      applications: applicationsByStudent.reduce((sum, row) => sum + row._count._all, 0),
    },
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
    uniqueStudentCount: applicationsByStudent.length,
  }
}
