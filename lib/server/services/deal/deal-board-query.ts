import { getPeriodBoundaries } from "@/lib/server/services/dashboard/types"
import { DealStatus } from "./deal.enums"
import type { DealDateRangeFilter } from "./deal.types"

/**
 * Kanban va eksport uchun umumiy query-parametr parseri — ikkala endpoint bir xil
 * filtrlar (owner/status/sana/manba/qidiruv) bilan ishlashi uchun.
 */
export interface ParsedDealBoardQuery {
  pipelineId?: string
  stageId?: string
  ownerId?: string
  branchId?: string
  leadSourceId?: string
  search?: string
  status?: DealStatus
  showClosed?: boolean
  dateRange: DealDateRangeFilter | null
  cursor?: string
  limit?: number
}

const MAX_SEARCH_LENGTH = 100

function parseIsoDateOnly(value: string | null): string | undefined {
  if (!value) return undefined
  const trimmed = value.trim()
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : undefined
}

function optionalParam(searchParams: URLSearchParams, key: string): string | undefined {
  const value = searchParams.get(key)?.trim()
  return value ? value : undefined
}

export function parseDealBoardSearchParams(searchParams: URLSearchParams): ParsedDealBoardQuery {
  const statusParam = optionalParam(searchParams, "status")
  const status =
    statusParam === DealStatus.OPEN || statusParam === DealStatus.WON || statusParam === DealStatus.LOST
      ? statusParam
      : undefined

  const showClosedParam = searchParams.get("showClosed")
  const showClosed = showClosedParam === "true" ? true : showClosedParam === "false" ? false : undefined

  const period = optionalParam(searchParams, "period")
  const tzOffsetRaw = Number(searchParams.get("tzOffsetMinutes") ?? "0")
  const tzOffsetMinutes = Number.isFinite(tzOffsetRaw) ? tzOffsetRaw : 0
  const dateField = searchParams.get("dateField") === "closedAt" ? "closedAt" : "createdAt"
  const dateRange: DealDateRangeFilter | null =
    period && period !== "all"
      ? (() => {
          const range = getPeriodBoundaries(
            period,
            tzOffsetMinutes,
            parseIsoDateOnly(searchParams.get("startDate")),
            parseIsoDateOnly(searchParams.get("endDate"))
          )
          return { field: dateField, start: range.start, end: range.end }
        })()
      : null

  const limitRaw = Number(searchParams.get("limit") ?? "")
  const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.trunc(limitRaw) : undefined

  const search = optionalParam(searchParams, "search")?.slice(0, MAX_SEARCH_LENGTH)

  return {
    pipelineId: optionalParam(searchParams, "pipelineId"),
    stageId: optionalParam(searchParams, "stageId"),
    ownerId: optionalParam(searchParams, "ownerId"),
    branchId: optionalParam(searchParams, "branchId"),
    leadSourceId: optionalParam(searchParams, "leadSourceId"),
    search,
    status,
    showClosed,
    dateRange,
    cursor: optionalParam(searchParams, "cursor"),
    limit,
  }
}
