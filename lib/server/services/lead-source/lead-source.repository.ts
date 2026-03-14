import { prisma } from "@/lib/server/db"
import {
  LeadSourceFilters,
  LeadSourceCreateInput,
  LeadSourceUpdateMutationData,
} from "./lead-source.types"

export async function findLeadSources(filters: LeadSourceFilters) {
  const { workspaceId, active, includeCounts = false } = filters

  return prisma.leadSource.findMany({
    where: { 
      workspaceId,
      deletedAt: null,
      ...(active !== undefined && { active }),
    },
    orderBy: { name: "asc" },
    ...(includeCounts && { 
      include: { 
        _count: { 
          select: { contacts: true, deals: true } 
        } 
      } 
    }),
  })
}

export async function findLeadSourceById(id: string, workspaceId: string) {
  return prisma.leadSource.findFirst({
    where: { id, workspaceId, deletedAt: null },
  })
}

export async function findLeadSourceBySlug(slug: string, workspaceId: string) {
  return prisma.leadSource.findFirst({
    where: { slug, workspaceId, deletedAt: null },
  })
}

export async function createLeadSource(data: LeadSourceCreateInput) {
  const existing = await prisma.leadSource.findFirst({
    where: {
      workspaceId: data.workspaceId,
      slug: data.slug,
    },
  })

  if (existing) {
    return prisma.leadSource.update({
      where: { id: existing.id, workspaceId: data.workspaceId },
      data: {
        name: data.name,
        slug: data.slug,
        active: data.active ?? true,
        deletedAt: null,
      },
    })
  }

  return prisma.leadSource.create({
    data: {
      workspaceId: data.workspaceId,
      name: data.name,
      slug: data.slug,
      active: data.active ?? true,
    },
  })
}

export async function upsertLeadSource(workspaceId: string, slug: string, name: string) {
  const existing = await prisma.leadSource.findFirst({
    where: { workspaceId, slug },
  })

  if (existing) {
    return prisma.leadSource.update({
      where: { id: existing.id, workspaceId },
      data: {
        name,
        active: true,
        deletedAt: null,
      },
    })
  }

  return prisma.leadSource.create({
    data: { workspaceId, slug, name, active: true },
  })
}

export async function updateLeadSource(
  id: string,
  workspaceId: string,
  data: LeadSourceUpdateMutationData
) {
  return prisma.leadSource.update({
    where: { id, workspaceId, deletedAt: null },
    data,
  })
}

export async function deleteLeadSource(id: string, workspaceId: string) {
  return prisma.leadSource.update({
    where: { id, workspaceId, deletedAt: null },
    data: { deletedAt: new Date(), active: false },
  })
}
