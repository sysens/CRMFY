import { Prisma } from "@prisma/client"
import * as repo from "./lead-source.repository"
import { LeadSourceFilters, LeadSourceCreateInput, LeadSourceUpdateInput } from "./lead-source.types"
import { logger } from "@/lib/server/logger"

export function slugifyLeadSource(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

export class LeadSourceService {
  async list(filters: LeadSourceFilters) {
    return repo.findLeadSources(filters)
  }

  async getById(id: string, workspaceId: string) {
    return repo.findLeadSourceById(id, workspaceId)
  }

  async getBySlug(slug: string, workspaceId: string) {
    return repo.findLeadSourceBySlug(slug, workspaceId)
  }

  async create(data: LeadSourceCreateInput) {
    const source = await repo.createLeadSource(data)

    logger.info({
      type: "business_event",
      event: "lead_source_created",
      leadSourceId: source.id,
      workspaceId: data.workspaceId,
    })

    return source
  }

  async ensureLeadSource(workspaceId: string, slug: string, name: string) {
    return repo.upsertLeadSource(workspaceId, slug, name)
  }

  async update(id: string, workspaceId: string, data: LeadSourceUpdateInput) {
    const updateData: Prisma.LeadSourceUpdateInput = {}
    if (data.name !== undefined) updateData.name = data.name
    if (data.slug !== undefined) updateData.slug = data.slug
    if (data.active !== undefined) updateData.active = data.active

    const source = await repo.updateLeadSource(id, workspaceId, updateData)

    logger.info({
      type: "business_event",
      event: "lead_source_updated",
      leadSourceId: id,
      workspaceId,
    })

    return source
  }

  async delete(id: string, workspaceId: string) {
    await repo.deleteLeadSource(id, workspaceId)

    logger.info({
      type: "business_event",
      event: "lead_source_deleted",
      leadSourceId: id,
      workspaceId,
    })
  }
}

export const leadSourceService = new LeadSourceService()
