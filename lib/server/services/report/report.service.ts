/**
 * Report Service
 * 
 * Bu service barcha report operatsiyalarini o'z ichiga oladi:
 * - Report CRUD operations
 * - Report execution
 * - Dynamic query building
 */

import type { InputJsonValue, JsonObject, JsonValue } from "@prisma/client/runtime/client"
import { escapeLikePattern } from "@/lib/server/contact-search"
import { prisma } from "@/lib/server/db"
import { logger } from "@/lib/server/logger"
import {
  ReportCreateInput,
  ReportUpdateInput,
  ReportConfig,
  ReportFilter,
  LegacyReportFilter,
  ReportDataRow,
  ReportEntity,
  ReportRunResult,
  StoredReportFilter,
  normalizeReportFilters,
} from "./report.types"

interface ReportExecutionScope {
  allowedEntities: ReadonlyArray<ReportEntity>
  canViewAllContacts: boolean
  canViewAllDeals: boolean
  userId: string
}

type LegacyFilterPredicate =
  | string
  | number
  | boolean
  | null
  | { contains: string; mode: "insensitive" }
  | { gt: string | number | boolean | null }
  | { lt: string | number | boolean | null }
  | { gte: string | number | boolean | null }
  | { lte: string | number | boolean | null }
  | { in: string[] }
  | { notIn: readonly string[] }

type ReportWhereValue = LegacyFilterPredicate | ReportWhereClause[] | ReportWhereClause

interface ReportWhereClause {
  [key: string]: ReportWhereValue | undefined
}

type ApplicationWhereClause = ReportWhereClause
type ContactWhereClause = ReportWhereClause
type DealWhereClause = ReportWhereClause

const QUERY_LIMIT = 1000

export class ReportService {
  private toInputJsonValue(config: ReportConfig): InputJsonValue {
    return JSON.parse(JSON.stringify(config)) as InputJsonValue
  }

  /**
   * Find all reports for a workspace
   * Returns both user's own reports and public reports
   */
  async findMany(workspaceId: string, userId: string, allowedEntities: ReadonlyArray<ReportEntity>) {
    const reports = await prisma.savedReport.findMany({
      where: {
        workspaceId,
        OR: [{ creatorId: userId }, { isPublic: true }],
      },
      orderBy: { updatedAt: "desc" },
    })

    return reports.filter((report: (typeof reports)[number]) =>
      this.canAccessReportEntity(report.config, allowedEntities)
    )
  }

  /**
   * Find a single report by ID
   * Checks ownership and public visibility
   */
  async findById(
    id: string,
    workspaceId: string,
    userId: string,
    allowedEntities: ReadonlyArray<ReportEntity>
  ) {
    const report = await prisma.savedReport.findFirst({
      where: {
        id,
        workspaceId,
        OR: [{ creatorId: userId }, { isPublic: true }],
      },
    })

    if (!report || !this.canAccessReportEntity(report.config, allowedEntities)) {
      return null
    }

    return report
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
        config: this.toInputJsonValue(input.config),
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

  /** Admin o'zinikidan tashqari ochiq hisobotlarni ham boshqaradi: ishdan ketgan xodimniki qolib ketmasin. */
  private findManageable(id: string, workspaceId: string, userId: string, isAdmin: boolean) {
    return prisma.savedReport.findFirst({
      where: {
        id,
        workspaceId,
        ...(isAdmin ? { OR: [{ creatorId: userId }, { isPublic: true }] } : { creatorId: userId }),
      },
      select: { id: true },
    })
  }

  /**
   * Update an existing report
   * Allowed for its creator, and for a workspace admin when the report is public
   */
  async update(id: string, workspaceId: string, userId: string, input: ReportUpdateInput, isAdmin = false) {
    const existing = await this.findManageable(id, workspaceId, userId, isAdmin)

    if (!existing) {
      return null
    }

    const report = await prisma.savedReport.update({
      where: { id },
      data: {
        name: input.name,
        description: input.description,
        type: input.type,
        config: input.config ? this.toInputJsonValue(input.config) : undefined,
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
   * Allowed for its creator, and for a workspace admin when the report is public
   */
  async delete(id: string, workspaceId: string, userId: string, isAdmin = false): Promise<boolean> {
    const existing = await this.findManageable(id, workspaceId, userId, isAdmin)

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
  async run(
    id: string,
    workspaceId: string,
    userId: string,
    scope: ReportExecutionScope
  ): Promise<ReportRunResult | null> {
    const report = await this.findById(id, workspaceId, userId, scope.allowedEntities)
    if (!report) {
      return null
    }

    const config = this.normalizeReportConfig(report.config)
    const where = this.buildWhereClause(config.entity, workspaceId, config.filters, scope)
    const data = await this.executeQuery(config.entity, where)
    const total = data.length < QUERY_LIMIT ? data.length : await this.countRows(config.entity, where)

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
      total,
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
    entity: ReportEntity,
    workspaceId: string,
    filters: ReportFilter[] | undefined,
    scope: ReportExecutionScope
  ): ApplicationWhereClause | ContactWhereClause | DealWhereClause {
    if (entity === "deals") {
      return this.buildDealWhereClause(workspaceId, filters, scope)
    }

    if (entity === "contacts") {
      return this.buildContactWhereClause(workspaceId, filters, scope)
    }

    return this.buildApplicationWhereClause(workspaceId, filters)
  }

  private buildDealWhereClause(
    workspaceId: string,
    filters: ReportFilter[] | undefined,
    scope: ReportExecutionScope
  ): DealWhereClause {
    const clauses: DealWhereClause[] = []

    for (const filter of filters ?? []) {
      if (filter.kind === "serviceType") {
        clauses.push({ serviceTypeId: filter.serviceTypeId })
        continue
      }

      if (filter.kind === "university") {
        clauses.push({ universityId: filter.universityId })
        continue
      }

      if (filter.kind === "stage") {
        clauses.push({ stageId: filter.stageId })
        continue
      }

      clauses.push(this.buildLegacyDealClause(filter))
    }

    return clauses.length > 0
      ? {
          workspaceId,
          deletedAt: null,
          ...(!scope.canViewAllDeals ? { ownerId: scope.userId } : {}),
          AND: clauses,
        }
      : {
          workspaceId,
          deletedAt: null,
          ...(!scope.canViewAllDeals ? { ownerId: scope.userId } : {}),
        }
  }

  private buildContactWhereClause(
    workspaceId: string,
    filters: ReportFilter[] | undefined,
    scope: ReportExecutionScope
  ): ContactWhereClause {
    const clauses = (filters ?? [])
      .filter((filter): filter is LegacyReportFilter => filter.kind === "legacy")
      .map((filter: LegacyReportFilter) => this.buildLegacyContactClause(filter))

    return clauses.length > 0
      ? {
          workspaceId,
          deletedAt: null,
          ...(!scope.canViewAllContacts ? { ownerId: scope.userId } : {}),
          AND: clauses,
        }
      : {
          workspaceId,
          deletedAt: null,
          ...(!scope.canViewAllContacts ? { ownerId: scope.userId } : {}),
        }
  }

  private buildApplicationWhereClause(
    workspaceId: string,
    filters?: ReportFilter[]
  ): ApplicationWhereClause {
    const clauses = (filters ?? [])
      .filter((filter): filter is LegacyReportFilter => filter.kind === "legacy")
      .map((filter: LegacyReportFilter) => this.buildLegacyApplicationClause(filter))

    return clauses.length > 0
      ? {
          workspaceId,
          contact: { deletedAt: null },
          AND: clauses,
        }
      : {
          workspaceId,
          contact: { deletedAt: null },
        }
  }

  private async countRows(
    entity: ReportConfig["entity"],
    where: ApplicationWhereClause | ContactWhereClause | DealWhereClause
  ): Promise<number> {
    switch (entity) {
      case "applications":
        return prisma.application.count({ where: where as ApplicationWhereClause })
      case "deals":
        return prisma.deal.count({ where: where as DealWhereClause })
      case "contacts":
        return prisma.contact.count({ where: where as ContactWhereClause })
    }
  }

  /**
   * Execute query for a specific entity type (newest records first)
   */
  private async executeQuery(
    entity: ReportConfig["entity"],
    where: ApplicationWhereClause | ContactWhereClause | DealWhereClause
  ): Promise<ReportDataRow[]> {
    // id: import qilingan yozuvlarning createdAt'i bir xil bo'lsa ham tartib o'zgarmaydi
    const orderBy = [{ createdAt: "desc" as const }, { id: "desc" as const }]

    switch (entity) {
      case "applications":
        return prisma.application.findMany({
          where: where as ApplicationWhereClause,
          include: {
            contact: { select: { id: true, name: true, email: true } },
            university: { select: { id: true, name: true } },
            program: { select: { id: true, name: true } },
          },
          orderBy,
          take: QUERY_LIMIT,
        })

      case "deals":
        return prisma.deal.findMany({
          where: where as DealWhereClause,
          include: {
            contact: { select: { id: true, name: true } },
            owner: { select: { id: true, name: true } },
            stage: { select: { id: true, name: true, pipeline: { select: { id: true, name: true } } } },
          },
          orderBy,
          take: QUERY_LIMIT,
        })

      case "contacts":
        return prisma.contact.findMany({
          where: where as ContactWhereClause,
          orderBy,
          take: QUERY_LIMIT,
        })

      default:
        return []
    }
  }

  private normalizeReportConfig(config: JsonValue): ReportConfig {
    const configObject =
      config && typeof config === "object" && !Array.isArray(config)
        ? (config as JsonObject)
        : null

    const entityValue = configObject?.entity
    const entity: ReportEntity =
      entityValue === "applications" || entityValue === "contacts" || entityValue === "deals"
        ? entityValue
        : "deals"

    const rawColumns = configObject?.columns
    const columns =
      Array.isArray(rawColumns)
        ? rawColumns.filter((item): item is string => typeof item === "string")
        : undefined

    const rawFilters = configObject?.filters
    const filters = Array.isArray(rawFilters)
      ? normalizeReportFilters(this.collectStoredReportFilters(rawFilters))
      : []

    const rawGroupBy = configObject?.groupBy
    const groupBy =
      Array.isArray(rawGroupBy)
        ? rawGroupBy.filter((item): item is string => typeof item === "string")
        : undefined

    const orderByObject =
      configObject?.orderBy && typeof configObject.orderBy === "object" && !Array.isArray(configObject.orderBy)
        ? (configObject.orderBy as JsonObject)
        : null
    const dateRangeObject =
      configObject?.dateRange && typeof configObject.dateRange === "object" && !Array.isArray(configObject.dateRange)
        ? (configObject.dateRange as JsonObject)
        : null

    return {
      entity,
      columns,
      filters,
      groupBy,
      orderBy:
        orderByObject &&
        typeof orderByObject.field === "string" &&
        (orderByObject.direction === "asc" || orderByObject.direction === "desc")
          ? {
              field: orderByObject.field,
              direction: orderByObject.direction,
            }
          : undefined,
      chartType: typeof configObject?.chartType === "string" ? configObject.chartType : undefined,
      dateRange: dateRangeObject
        ? {
            start: typeof dateRangeObject.start === "string" ? dateRangeObject.start : undefined,
            end: typeof dateRangeObject.end === "string" ? dateRangeObject.end : undefined,
            preset: typeof dateRangeObject.preset === "string" ? dateRangeObject.preset : undefined,
          }
        : undefined,
    }
  }

  private canAccessReportEntity(
    config: JsonValue,
    allowedEntities: ReadonlyArray<ReportEntity>
  ): boolean {
    if (allowedEntities.length === 0) {
      return false
    }

    const normalizedConfig = this.normalizeReportConfig(config)
    return allowedEntities.includes(normalizedConfig.entity)
  }

  private collectStoredReportFilters(values: JsonValue[]): StoredReportFilter[] {
    const filters: StoredReportFilter[] = []

    for (const value of values) {
      const filter = this.parseStoredReportFilter(value)
      if (filter) {
        filters.push(filter)
      }
    }

    return filters
  }

  private parseStoredReportFilter(value: JsonValue): StoredReportFilter | null {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return null
    }

    const record = value as JsonObject
    const kind = record.kind

    if (kind === "serviceType") {
      return typeof record.serviceTypeId === "string"
        ? { kind: "serviceType", serviceTypeId: record.serviceTypeId }
        : null
    }

    if (kind === "university") {
      return typeof record.universityId === "string"
        ? { kind: "university", universityId: record.universityId }
        : null
    }

    if (kind === "stage") {
      return typeof record.stageId === "string"
        ? { kind: "stage", stageId: record.stageId }
        : null
    }

    if (kind === "legacy") {
      return (
        typeof record.field === "string" &&
        typeof record.operator === "string" &&
        "value" in record
      )
        ? {
            field: record.field,
            operator: record.operator,
            value: record.value ?? null,
          }
        : null
    }

    if (
      typeof record.field === "string" &&
      typeof record.operator === "string" &&
      "value" in record
    ) {
      return {
        field: record.field,
        operator: record.operator,
        value: record.value ?? null,
      }
    }

    return null
  }

  private buildLegacyDealClause(filter: LegacyReportFilter): DealWhereClause {
    return { [filter.field]: this.buildLegacyPredicate(filter) } as DealWhereClause
  }

  private buildLegacyContactClause(filter: LegacyReportFilter): ContactWhereClause {
    return { [filter.field]: this.buildLegacyPredicate(filter) } as ContactWhereClause
  }

  private buildLegacyApplicationClause(filter: LegacyReportFilter): ApplicationWhereClause {
    return { [filter.field]: this.buildLegacyPredicate(filter) } as ApplicationWhereClause
  }

  private buildLegacyPredicate(filter: LegacyReportFilter): LegacyFilterPredicate {
    switch (filter.operator) {
      case "equals":
        return filter.value
      case "contains":
        return typeof filter.value === "string"
          ? { contains: escapeLikePattern(filter.value), mode: "insensitive" }
          : filter.value
      case "gt":
        return { gt: filter.value }
      case "lt":
        return { lt: filter.value }
      case "gte":
        return { gte: filter.value }
      case "lte":
        return { lte: filter.value }
    }
  }
}

export const reportService = new ReportService()
