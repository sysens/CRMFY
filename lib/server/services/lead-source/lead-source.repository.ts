import { Prisma } from "@prisma/client"
import { prisma } from "@/lib/server/db"
import { LeadSourceFilters, LeadSourceCreateInput } from "./lead-source.types"

export async function findLeadSources(filters: LeadSourceFilters) {
  const { workspaceId, active, includeCounts = false } = filters

  return prisma.leadSource.findMany({
    where: { 
      workspaceId,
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
    where: { id, workspaceId },
  })
}

export async function findLeadSourceBySlug(slug: string, workspaceId: string) {
  return prisma.leadSource.findFirst({
    where: { slug, workspaceId },
  })
}

export async function createLeadSource(data: LeadSourceCreateInput) {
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
  return prisma.leadSource.upsert({
    where: { workspaceId_slug: { workspaceId, slug } },
    create: { workspaceId, slug, name, active: true },
    update: {},
  })
}

export async function updateLeadSource(id: string, workspaceId: string, data: Prisma.LeadSourceUpdateInput) {
  return prisma.leadSource.update({
    where: { id, workspaceId },
    data,
  })
}

export async function deleteLeadSource(id: string, workspaceId: string) {
  return prisma.leadSource.delete({
    where: { id, workspaceId },
  })
}
