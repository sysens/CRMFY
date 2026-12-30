import { PrismaClientKnownRequestError } from "@prisma/client/runtime/client"

import { prisma } from "@/lib/server/db"
import { findLeadSourceIncludingDeleted } from "@/lib/server/lead-sources"
import {
  LeadSourceFilters,
  LeadSourceCreateInput,
  LeadSourceUpdateMutationData,
} from "./lead-source.types"

const live = { where: { deletedAt: null } }
/** O'chirilgan yozuvlar sanalmaydi — raqamlar ro'yxatlardagi bilan bir xil */
export const LEAD_SOURCE_COUNTS = { select: { contacts: live, deals: live, leads: live } }

export async function findLeadSources(filters: LeadSourceFilters) {
  const { workspaceId, active, includeCounts = false } = filters

  return prisma.leadSource.findMany({
    where: { 
      workspaceId,
      deletedAt: null,
      ...(active !== undefined && { active }),
    },
    orderBy: { name: "asc" },
    ...(includeCounts && { include: { _count: LEAD_SOURCE_COUNTS } }),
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

/** Slug band bo'lsa null: mavjud manba jimgina qayta nomlanmaydi */
export async function createLeadSource({ workspaceId, slug, name, active = true }: LeadSourceCreateInput) {
  const existing = await findLeadSourceIncludingDeleted(workspaceId, slug)
  if (existing && !existing.deletedAt) return null

  try {
    if (existing) {
      return await prisma.leadSource.update({
        where: { id: existing.id, workspaceId },
        data: { name, active, deletedAt: null },
      })
    }
    return await prisma.leadSource.create({ data: { workspaceId, slug, name, active } })
  } catch (error) {
    if (error instanceof PrismaClientKnownRequestError && error.code === "P2002") return null
    throw error
  }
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
