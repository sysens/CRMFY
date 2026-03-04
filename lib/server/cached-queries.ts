import { prisma } from "./db"
import { withCache, invalidateCache, CACHE_TTL } from "./cache"

export async function getCachedPipelines(workspaceId: string) {
  return withCache(
    `pipelines:${workspaceId}`,
    CACHE_TTL.PIPELINES,
    async () => {
      return prisma.pipeline.findMany({
        where: { workspaceId },
        include: {
          stages: {
            orderBy: { order: "asc" },
          },
        },
        orderBy: { createdAt: "asc" },
      })
    }
  )
}

export async function getCachedLeadSources(workspaceId: string) {
  return withCache(
    `lead_sources:${workspaceId}`,
    CACHE_TTL.WORKSPACE,
    async () => {
      return prisma.leadSource.findMany({
        where: { workspaceId },
        orderBy: { name: "asc" },
      })
    }
  )
}

export async function getCachedUniversities(workspaceId: string) {
  return withCache(
    `universities:${workspaceId}`,
    CACHE_TTL.WORKSPACE,
    async () => {
      return prisma.university.findMany({
        where: { workspaceId, isActive: true },
        include: {
          faculties: { orderBy: { name: "asc" } },
          programs: {
            where: { isActive: true },
            include: {
              faculty: true,
            },
            orderBy: [{ name: "asc" }],
          },
        },
        orderBy: { name: "asc" },
      })
    }
  )
}

export async function getCachedWorkspaceMembers(workspaceId: string) {
  return withCache(
    `members:${workspaceId}`,
    CACHE_TTL.WORKSPACE,
    async () => {
      return prisma.workspaceMember.findMany({
        where: { workspaceId },
        include: {
          user: {
            select: { id: true, name: true, email: true },
          },
        },
      })
    }
  )
}

export async function invalidatePipelinesCache(workspaceId: string) {
  await invalidateCache(`pipelines:${workspaceId}`)
}

export async function invalidateLeadSourcesCache(workspaceId: string) {
  await invalidateCache(`lead_sources:${workspaceId}`)
}

export async function invalidateUniversitiesCache(workspaceId: string) {
  await invalidateCache(`universities:${workspaceId}`)
}

export async function invalidateMembersCache(workspaceId: string) {
  await invalidateCache(`members:${workspaceId}`)
}

export async function invalidateWorkspaceCache(workspaceId: string) {
  await Promise.all([
    invalidatePipelinesCache(workspaceId),
    invalidateLeadSourcesCache(workspaceId),
    invalidateUniversitiesCache(workspaceId),
    invalidateMembersCache(workspaceId),
  ])
}
