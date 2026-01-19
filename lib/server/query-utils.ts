import { prisma } from "./db"
import { Prisma } from "@prisma/client"

export type WorkspaceScoped = {
  workspaceId: string
  deletedAt?: Date | null
}

export function withWorkspace<T extends Record<string, unknown>>(
  workspaceId: string,
  where?: T
): T & WorkspaceScoped {
  return {
    ...where,
    workspaceId,
    deletedAt: null,
  } as T & WorkspaceScoped
}

export function softDeleteWhere<T extends Record<string, unknown>>(
  where: T
): T & { deletedAt: null } {
  return {
    ...where,
    deletedAt: null,
  } as T & { deletedAt: null }
}

export interface PaginationOptions {
  page?: number
  limit?: number
  maxLimit?: number
}

export interface PaginationResult {
  skip: number
  take: number
  page: number
  limit: number
}

export function getPagination(options: PaginationOptions = {}): PaginationResult {
  const { page = 1, limit = 20, maxLimit = 100 } = options
  const safePage = Math.max(1, page)
  const safeLimit = Math.min(maxLimit, Math.max(1, limit))

  return {
    skip: (safePage - 1) * safeLimit,
    take: safeLimit,
    page: safePage,
    limit: safeLimit,
  }
}

export function paginatedResponse<T>(
  items: T[],
  total: number,
  pagination: PaginationResult
) {
  const { page, limit } = pagination
  return {
    items,
    total,
    page,
    limit,
    hasMore: page * limit < total,
    totalPages: Math.ceil(total / limit),
  }
}

type OrderDirection = "asc" | "desc"

export interface OrderByOptions {
  field?: string
  direction?: OrderDirection
}

export function getOrderBy(
  options: OrderByOptions,
  allowedFields: string[] = ["createdAt", "updatedAt", "name", "title"],
  defaultField = "createdAt",
  defaultDirection: OrderDirection = "desc"
): Record<string, OrderDirection> {
  const { field = defaultField, direction = defaultDirection } = options

  if (!allowedFields.includes(field)) {
    return { [defaultField]: defaultDirection }
  }

  return { [field]: direction }
}

export async function findManyWithCount<T, W extends Record<string, unknown>>(
  model: { findMany: (args: unknown) => Promise<T[]>; count: (args: unknown) => Promise<number> },
  args: {
    where: W
    skip?: number
    take?: number
    orderBy?: Record<string, unknown>
    include?: Record<string, unknown>
    select?: Record<string, unknown>
  }
): Promise<{ items: T[]; total: number }> {
  const [items, total] = await Promise.all([
    model.findMany(args),
    model.count({ where: args.where }),
  ])

  return { items, total }
}

export class WorkspaceQueryBuilder<T> {
  private workspaceId: string
  private whereClause: Record<string, unknown> = {}
  private includeClause: Record<string, unknown> = {}
  private orderByClause: Record<string, unknown> = {}
  private pagination: PaginationResult | null = null

  constructor(workspaceId: string) {
    this.workspaceId = workspaceId
    this.whereClause = { workspaceId, deletedAt: null }
  }

  where(conditions: Record<string, unknown>): this {
    this.whereClause = { ...this.whereClause, ...conditions }
    return this
  }

  search(searchTerm: string | null | undefined, fields: string[]): this {
    if (!searchTerm?.trim()) return this

    const term = searchTerm.trim()
    this.whereClause.OR = fields.map((field) => ({
      [field]: { contains: term, mode: "insensitive" },
    }))
    return this
  }

  filter(filters: Record<string, unknown>): this {
    Object.entries(filters).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== "") {
        this.whereClause[key] = value
      }
    })
    return this
  }

  dateRange(
    field: string,
    from?: Date | string | null,
    to?: Date | string | null
  ): this {
    if (from || to) {
      const range: Record<string, Date> = {}
      if (from) range.gte = new Date(from)
      if (to) range.lte = new Date(to)
      this.whereClause[field] = range
    }
    return this
  }

  include(relations: Record<string, unknown>): this {
    this.includeClause = { ...this.includeClause, ...relations }
    return this
  }

  orderBy(field: string, direction: OrderDirection = "desc"): this {
    this.orderByClause = { [field]: direction }
    return this
  }

  paginate(options: PaginationOptions): this {
    this.pagination = getPagination(options)
    return this
  }

  build(): {
    where: Record<string, unknown>
    include?: Record<string, unknown>
    orderBy: Record<string, unknown>
    skip?: number
    take?: number
  } {
    const result: {
      where: Record<string, unknown>
      include?: Record<string, unknown>
      orderBy: Record<string, unknown>
      skip?: number
      take?: number
    } = {
      where: this.whereClause,
      orderBy: Object.keys(this.orderByClause).length > 0
        ? this.orderByClause
        : { createdAt: "desc" },
    }

    if (Object.keys(this.includeClause).length > 0) {
      result.include = this.includeClause
    }

    if (this.pagination) {
      result.skip = this.pagination.skip
      result.take = this.pagination.take
    }

    return result
  }

  getPagination(): PaginationResult | null {
    return this.pagination
  }
}

export function createWorkspaceQuery(workspaceId: string): WorkspaceQueryBuilder<unknown> {
  return new WorkspaceQueryBuilder(workspaceId)
}

export const optimizedIncludes = {
  contact: {
    minimal: {
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
      },
    },
    withOwner: {
      include: {
        owner: {
          select: { id: true, name: true, email: true },
        },
      },
    },
  },
  deal: {
    minimal: {
      select: {
        id: true,
        title: true,
        valueCents: true,
        status: true,
      },
    },
    withStage: {
      include: {
        stage: {
          select: { id: true, name: true, color: true },
        },
        pipeline: {
          select: { id: true, name: true },
        },
      },
    },
    kanban: {
      include: {
        contact: {
          select: { id: true, name: true, email: true, phone: true },
        },
        owner: {
          select: { id: true, name: true, avatarUrl: true },
        },
        stage: {
          select: { id: true, name: true, color: true },
        },
      },
    },
  },
  lead: {
    minimal: {
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        status: true,
      },
    },
    withOwner: {
      include: {
        owner: {
          select: { id: true, name: true, email: true },
        },
        leadSource: {
          select: { id: true, name: true },
        },
      },
    },
  },
  conversation: {
    list: {
      include: {
        contact: {
          select: { id: true, name: true, email: true, phone: true },
        },
        channelAccount: {
          select: { id: true, name: true, provider: true },
        },
        assignedUser: {
          select: { id: true, name: true, avatarUrl: true },
        },
      },
    },
    detail: {
      include: {
        contact: true,
        deal: true,
        lead: true,
        channelAccount: true,
        assignedUser: true,
        messages: {
          orderBy: { createdAt: "asc" as const },
          take: 50,
        },
      },
    },
  },
}

export async function batchUpdateByWorkspace<T>(
  model: { updateMany: (args: { where: Record<string, unknown>; data: T }) => Promise<unknown> },
  workspaceId: string,
  ids: string[],
  data: T
): Promise<void> {
  if (ids.length === 0) return

  await model.updateMany({
    where: {
      workspaceId,
      id: { in: ids },
      deletedAt: null,
    },
    data,
  })
}

export async function softDeleteByWorkspace(
  model: { updateMany: (args: { where: Record<string, unknown>; data: { deletedAt: Date } }) => Promise<unknown> },
  workspaceId: string,
  ids: string[]
): Promise<void> {
  if (ids.length === 0) return

  await model.updateMany({
    where: {
      workspaceId,
      id: { in: ids },
      deletedAt: null,
    },
    data: { deletedAt: new Date() },
  })
}
