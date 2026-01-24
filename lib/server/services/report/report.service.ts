/**
 * Report Service
 * 
 * Bu service barcha report operatsiyalarini o'z ichiga oladi:
 * - Report CRUD operations
 * - Report execution
 * - Dynamic query building
 */

import { Prisma } from "@prisma/client"
import { prisma } from "@/lib/server/db"
import { logger } from "@/lib/server/logger"
import {
  ReportCreateInput,
  ReportUpdateInput,
  ReportConfig,
  ReportFilter,
  ReportRunResult,
} from "./report.types"

export class ReportService {
  /**
   * Find all reports for a workspace
   * Returns both user's own reports and public reports
   */
  async findMany(workspaceId: string, userId: string) {
    return prisma.savedReport.findMany({
      where: {
        workspaceId,
        OR: [{ creatorId: userId }, { isPublic: true }],
      },
      orderBy: { updatedAt: "desc" },
    })
  }

  /**
   * Find a single report by ID
   * Checks ownership and public visibility
   */
  async findById(id: string, workspaceId: string, userId: string) {
    return prisma.savedReport.findFirst({
      where: {
        id,
        workspaceId,
        OR: [{ creatorId: userId }, { isPublic: true }],
      },
    })
  }

  /**
   * Create a new report
   */
  async create(input: ReportCreateInput) {
    const report = await prisma.savedReport.create({
      data: {
        workspaceId: input.workspaceId,
        creatorId: input.creatorId,
        name: input.name,
        description: input.description,
        type: input.type,
        config: input.config as unknown as Prisma.InputJsonValue,
        schedule: input.schedule,
        isPublic: input.isPublic ?? false,
      },
    })

    logger.info({
      type: "business_event",
      event: "report_created",
      reportId: report.id,
      workspaceId: input.workspaceId,
    })

    return report
  }

  /**
   * Update an existing report
   * Only the creator can update their report
   */
  async update(id: string, workspaceId: string, userId: string, input: ReportUpdateInput) {
    const existing = await prisma.savedReport.findFirst({
      where: { id, workspaceId, creatorId: userId },
    })

    if (!existing) {
      return null
    }

    const report = await prisma.savedReport.update({
      where: { id },
      data: {
        name: input.name,
        description: input.description,
        config: input.config as unknown as Prisma.InputJsonValue | undefined,
        schedule: input.schedule,
        isPublic: input.isPublic,
      },
    })

    logger.info({
      type: "business_event",
      event: "report_updated",
      reportId: id,
      workspaceId,
    })

    return report
  }

  /**
   * Delete a report
   * Only the creator can delete their report
   */
  async delete(id: string, workspaceId: string, userId: string): Promise<boolean> {
    const existing = await prisma.savedReport.findFirst({
      where: { id, workspaceId, creatorId: userId },
    })

    if (!existing) {
      return false
    }

    await prisma.savedReport.delete({ where: { id } })

    logger.info({
      type: "business_event",
      event: "report_deleted",
      reportId: id,
      workspaceId,
    })

    return true
  }

  /**
   * Execute a report and return results
   * Builds dynamic queries based on report configuration
   */
  async run(id: string, workspaceId: string, userId: string): Promise<ReportRunResult | null> {
    const report = await this.findById(id, workspaceId, userId)
    if (!report) {
      return null
    }

    const config = report.config as unknown as ReportConfig
    const where = this.buildWhereClause(workspaceId, config.filters)
    const data = await this.executeQuery(config.entity, where)

    await prisma.savedReport.update({
      where: { id },
      data: { lastRunAt: new Date() },
    })

    logger.info({
      type: "business_event",
      event: "report_executed",
      reportId: id,
      workspaceId,
      resultCount: data.length,
    })

    return {
      data,
      report: {
        id: report.id,
        name: report.name,
        type: report.type,
        config: report.config,
      },
    }
  }

  /**
   * Build Prisma where clause from report filters
   */
  private buildWhereClause(
    workspaceId: string,
    filters?: ReportFilter[]
  ): Record<string, unknown> {
    const where: Record<string, unknown> = { workspaceId }

    if (!filters) return where

    for (const filter of filters) {
      switch (filter.operator) {
        case "equals":
          where[filter.field] = filter.value
          break
        case "contains":
          where[filter.field] = { contains: filter.value, mode: "insensitive" }
          break
        case "gt":
          where[filter.field] = { gt: filter.value }
          break
        case "lt":
          where[filter.field] = { lt: filter.value }
          break
        case "gte":
          where[filter.field] = { gte: filter.value }
          break
        case "lte":
          where[filter.field] = { lte: filter.value }
          break
      }
    }

    return where
  }

  /**
   * Execute query for a specific entity type
   */
  private async executeQuery(
    entity: ReportConfig["entity"],
    where: Record<string, unknown>
  ): Promise<unknown[]> {
    const QUERY_LIMIT = 1000

    switch (entity) {
      case "applications":
        return prisma.application.findMany({
          where: where as Prisma.ApplicationWhereInput,
          include: {
            contact: { select: { id: true, name: true, email: true } },
            university: { select: { id: true, name: true } },
            program: { select: { id: true, name: true } },
          },
          take: QUERY_LIMIT,
        })

      case "deals":
        return prisma.deal.findMany({
          where: where as Prisma.DealWhereInput,
          include: {
            contact: { select: { id: true, name: true } },
            owner: { select: { id: true, name: true } },
            stage: { select: { id: true, name: true } },
          },
          take: QUERY_LIMIT,
        })

      case "contacts":
        return prisma.contact.findMany({
          where: where as Prisma.ContactWhereInput,
          take: QUERY_LIMIT,
        })

      case "commissions":
        return prisma.commissionEarning.findMany({
          where: where as Prisma.CommissionEarningWhereInput,
          include: {
            application: {
              include: {
                contact: { select: { id: true, name: true } },
                university: { select: { id: true, name: true } },
              },
            },
          },
          take: QUERY_LIMIT,
        })

      default:
        return []
    }
  }
}

export const reportService = new ReportService()
