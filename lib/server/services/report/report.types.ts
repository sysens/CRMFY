/**
 * Report Service Types
 * 
 * Bu modul report uchun barcha type'larni o'z ichiga oladi
 */

import { ReportType, Prisma } from "@prisma/client"

export interface ReportFilter {
  field: string
  operator: "equals" | "contains" | "gt" | "lt" | "gte" | "lte"
  value: unknown
}

export interface ReportConfig {
  entity: "applications" | "deals" | "contacts" | "commissions"
  columns?: string[]
  filters?: ReportFilter[]
  groupBy?: string[]
  orderBy?: {
    field: string
    direction: "asc" | "desc"
  }
  chartType?: string
  dateRange?: {
    start?: string
    end?: string
    preset?: string
  }
}

export interface ReportCreateInput {
  workspaceId: string
  creatorId: string
  name: string
  description?: string | null
  type: ReportType
  config: ReportConfig
  schedule?: string | null
  isPublic?: boolean
}

export interface ReportUpdateInput {
  name?: string
  description?: string | null
  config?: ReportConfig
  schedule?: string | null
  isPublic?: boolean
}

export interface ReportRunResult {
  data: unknown[]
  report: {
    id: string
    name: string
    type: ReportType
    config: Prisma.JsonValue
  }
}
