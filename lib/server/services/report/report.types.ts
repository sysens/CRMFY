import { ReportType } from "@/lib/shared/prisma-enums"
import type { JsonValue } from "@prisma/client/runtime/client"

export type ReportEntity = "applications" | "deals" | "contacts"
export type ReportLegacyOperator = "equals" | "contains" | "gt" | "lt" | "gte" | "lte"
export type ReportFilterScalar = string | number | boolean | null

export interface LegacyReportFilter {
  kind: "legacy"
  field: string
  operator: ReportLegacyOperator
  value: ReportFilterScalar
}

export interface ServiceTypeReportFilter {
  kind: "serviceType"
  serviceTypeId: string
}

export interface UniversityReportFilter {
  kind: "university"
  universityId: string
}

export interface StageReportFilter {
  kind: "stage"
  stageId: string
}

export type ReportFilter =
  | LegacyReportFilter
  | ServiceTypeReportFilter
  | UniversityReportFilter
  | StageReportFilter

export interface ReportConfig {
  entity: ReportEntity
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
  type?: ReportType
  config?: ReportConfig
  schedule?: string | null
  isPublic?: boolean
}

export type ReportCellValue =
  | string
  | number
  | boolean
  | Date
  | null
  | ReportDataRow
  | ReportCellValue[]

export interface ReportDataRow {
  [key: string]: ReportCellValue
}

export interface ReportRunResult {
  data: ReportDataRow[]
  /** Shartga mos barcha yozuvlar soni: `data` so'rov chegarasida kesilgan bo'lishi mumkin. */
  total: number
  report: {
    id: string
    name: string
    type: ReportType
    config: JsonValue
  }
}

export type StoredReportFilter =
  | ReportFilter
  | {
      field: string
      operator: string
      value: JsonValue
    }

function isJsonScalar(value: JsonValue): value is ReportFilterScalar {
  return (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean" ||
    value === null
  )
}

function isLegacyOperator(value: string): value is ReportLegacyOperator {
  return ["equals", "contains", "gt", "lt", "gte", "lte"].includes(value)
}

export function normalizeReportFilters(filters: StoredReportFilter[] | undefined): ReportFilter[] {
  if (!filters || filters.length === 0) {
    return []
  }

  const normalized: ReportFilter[] = []

  for (const filter of filters) {
    if ("kind" in filter) {
      normalized.push(filter)
      continue
    }

    if (!isLegacyOperator(filter.operator) || !isJsonScalar(filter.value)) {
      continue
    }

    if (filter.field === "serviceTypeId" && typeof filter.value === "string" && filter.value) {
      normalized.push({ kind: "serviceType", serviceTypeId: filter.value })
      continue
    }

    if (filter.field === "universityId" && typeof filter.value === "string" && filter.value) {
      normalized.push({ kind: "university", universityId: filter.value })
      continue
    }

    if (filter.field === "stageId" && typeof filter.value === "string" && filter.value) {
      normalized.push({ kind: "stage", stageId: filter.value })
      continue
    }

    normalized.push({
      kind: "legacy",
      field: filter.field,
      operator: filter.operator,
      value: filter.value,
    })
  }

  return normalized
}
