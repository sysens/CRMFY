import { Prisma } from "@prisma/client"

export interface CursorPaginationParams {
  cursor?: string | null
  limit?: number
  direction?: "forward" | "backward"
}

export interface CursorPaginationResult<T> {
  data: T[]
  nextCursor: string | null
  prevCursor: string | null
  hasMore: boolean
  hasPrev: boolean
}

export interface OffsetPaginationParams {
  page?: number
  limit?: number
}

export interface OffsetPaginationResult<T> {
  data: T[]
  pagination: {
    page: number
    limit: number
    total: number
    totalPages: number
  }
}

export interface HybridPaginationParams extends OffsetPaginationParams, CursorPaginationParams {}

export interface HybridPaginationResult<T> {
  data: T[]
  pagination: {
    page: number
    limit: number
    total: number
    totalPages: number
    nextCursor: string | null
    hasMore: boolean
  }
}

export function buildCursorQuery<T extends { id: string }>(
  params: CursorPaginationParams,
  orderBy: { field: string; direction: "asc" | "desc" } = { field: "createdAt", direction: "desc" }
): {
  cursor: { id: string } | undefined
  skip: number | undefined
  take: number
  orderBy: Record<string, "asc" | "desc">[]
} {
  const { cursor, limit = 50 } = params
  const take = limit + 1

  return {
    cursor: cursor ? { id: cursor } : undefined,
    skip: cursor ? 1 : undefined,
    take,
    orderBy: [
      { [orderBy.field]: orderBy.direction },
      { id: orderBy.direction },
    ],
  }
}

export function processCursorResults<T extends { id: string }>(
  items: T[],
  limit: number
): CursorPaginationResult<T> {
  const hasMore = items.length > limit
  const data = hasMore ? items.slice(0, limit) : items
  const nextCursor = hasMore && data.length > 0 ? data[data.length - 1].id : null

  return {
    data,
    nextCursor,
    prevCursor: null,
    hasMore,
    hasPrev: false,
  }
}

export function processHybridResults<T extends { id: string }>(
  items: T[],
  total: number,
  params: HybridPaginationParams
): HybridPaginationResult<T> {
  const { page = 1, limit = 50, cursor } = params
  const hasMore = items.length > limit
  const data = hasMore ? items.slice(0, limit) : items
  const nextCursor = hasMore && data.length > 0 ? data[data.length - 1].id : null

  return {
    data,
    pagination: {
      page: cursor ? 1 : page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
      nextCursor,
      hasMore,
    },
  }
}

export function getOffsetFromPage(page: number, limit: number): number {
  return (page - 1) * limit
}

export function encodeCursor(data: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(data)).toString("base64url")
}

export function decodeCursor<T = Record<string, unknown>>(cursor: string): T | null {
  try {
    return JSON.parse(Buffer.from(cursor, "base64url").toString("utf-8")) as T
  } catch {
    return null
  }
}

export interface CompositeCursor {
  id: string
  createdAt: string
  [key: string]: string
}

export function buildCompositeCursor(
  item: { id: string; createdAt: Date; [key: string]: unknown },
  additionalFields: string[] = []
): string {
  const cursorData: CompositeCursor = {
    id: item.id,
    createdAt: item.createdAt.toISOString(),
  }

  for (const field of additionalFields) {
    if (item[field] !== undefined) {
      cursorData[field] = String(item[field])
    }
  }

  return encodeCursor(cursorData)
}

export function parseCompositeCursor(cursor: string): CompositeCursor | null {
  return decodeCursor<CompositeCursor>(cursor)
}
