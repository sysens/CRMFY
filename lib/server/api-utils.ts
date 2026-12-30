import { NextRequest, NextResponse } from "next/server"
import { getAuth, AuthContext } from "./auth"
import { logger } from "./logger"
import { ZodSchema, ZodError } from "zod"
import { prisma, runWithDbRequestScope } from "./db"
import { PrismaClientKnownRequestError } from "@prisma/client/runtime/client"
import { isMutatingMethod, validateCsrfToken } from "./csrf"
import { forbidden, localizeErrorResponse } from "./responses"

export interface ApiContext {
  auth: NonNullable<AuthContext>
  params?: Record<string, string>
}

type HandlerFn<T = unknown> = (
  req: NextRequest,
  ctx: ApiContext
) => Promise<NextResponse<T>>

interface ControllerOptions {
  requireAuth?: boolean
  requireWorkspace?: boolean
  requireAdmin?: boolean
  /** Mutating metodlar (POST/PUT/PATCH/DELETE) uchun CSRF tekshiruvi. Default: true. */
  requireCsrf?: boolean
  rateLimit?: {
    requests: number
    windowMs: number
  }
}

const DEFAULT_OPTIONS: ControllerOptions = {
  requireAuth: true,
  requireWorkspace: true,
  requireAdmin: false,
}

export function createHandler<T = unknown>(
  handler: HandlerFn<T>,
  options: ControllerOptions = {}
): (req: NextRequest, context?: { params?: Promise<Record<string, string>> }) => Promise<NextResponse> {
  const opts = { ...DEFAULT_OPTIONS, ...options }

  return async (req: NextRequest, context?: { params?: Promise<Record<string, string>> }) => {
    try {
      const auth = await getAuth(req)

      if (opts.requireAuth && !auth) {
        return NextResponse.json({ error: "Autentifikatsiya talab qilinadi" }, { status: 401 })
      }

      if (opts.requireWorkspace && (!auth?.workspace || !auth?.membership)) {
        return NextResponse.json({ error: "Ish maydoni tanlanmagan" }, { status: 403 })
      }

      if (opts.requireAdmin && !auth?.user?.isAdmin) {
        return NextResponse.json({ error: "Admin huquqi talab qilinadi" }, { status: 403 })
      }

      // withAuth bilan bir xil: cookie-asosli sessiya bilan ishlovchi mutating so'rovlar CSRF talab qiladi.
      if (opts.requireCsrf !== false && isMutatingMethod(req.method)) {
        const csrf = await validateCsrfToken(req)
        if (!csrf.valid) {
          logger.warn({ userId: auth?.user?.id, path: req.nextUrl.pathname }, "CSRF validation failed")
          return forbidden("Invalid CSRF token")
        }
      }

      const params = context?.params ? await context.params : undefined

      const workspaceId = auth?.workspace?.id
      if (workspaceId) {
        // Workspace-scoped Prisma himoyasi uchun so'rov doirasini o'rnatamiz (withAuth'dagi kabi).
        return await localizeErrorResponse(
          await runWithDbRequestScope({ workspaceId }, () => handler(req, { auth: auth!, params }))
        )
      }

      return await localizeErrorResponse(await handler(req, { auth: auth!, params }))
    } catch (error) {
      return handleApiError(error, req.url)
    }
  }
}

export function handleApiError(error: unknown, context?: string): NextResponse {
  if (error instanceof ZodError) {
    const issues: Record<string, string[]> = {}
    error.issues.forEach((err) => {
      const path = err.path.join(".")
      if (!issues[path]) issues[path] = []
      issues[path].push(err.message)
    })
    return NextResponse.json(
      { error: "Validatsiya xatosi", issues },
      { status: 400 }
    )
  }

  if (error instanceof PrismaClientKnownRequestError) {
    switch (error.code) {
      case "P2002":
        return NextResponse.json(
          { error: "Bu yozuv allaqachon mavjud" },
          { status: 409 }
        )
      case "P2025":
        return NextResponse.json(
          { error: "Yozuv topilmadi" },
          { status: 404 }
        )
      case "P2003":
        return NextResponse.json(
          { error: "Bog'liq yozuv topilmadi" },
          { status: 400 }
        )
      default:
        logger.error({ err: error, context, code: error.code }, "Prisma error")
        return NextResponse.json(
          { error: "Ma'lumotlar bazasi xatosi" },
          { status: 500 }
        )
    }
  }

  if (error instanceof Error) {
    logger.error({ err: error, context }, "API error")

    if (error.message.includes("unauthorized") || error.message.includes("Unauthorized")) {
      return NextResponse.json({ error: "Ruxsat yo'q" }, { status: 401 })
    }

    if (error.message.includes("forbidden") || error.message.includes("Forbidden")) {
      return NextResponse.json({ error: "Kirish rad etildi" }, { status: 403 })
    }

    if (error.message.includes("not found") || error.message.includes("Not found")) {
      return NextResponse.json({ error: "Topilmadi" }, { status: 404 })
    }

    if (process.env.NODE_ENV === "development") {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
  }

  logger.error({ err: error, context }, "Unexpected API error")
  return NextResponse.json({ error: "Server xatosi" }, { status: 500 })
}

export async function parseBody<T>(
  req: NextRequest,
  schema: ZodSchema<T>
): Promise<T> {
  const body = await req.json()
  return schema.parse(body)
}

export function successResponse<T>(data: T, status = 200): NextResponse<T> {
  return NextResponse.json(data, { status })
}

export function createdResponse<T>(data: T): NextResponse<T> {
  return NextResponse.json(data, { status: 201 })
}

export function noContentResponse(): NextResponse {
  return new NextResponse(null, { status: 204 })
}

export function notFoundResponse(message = "Topilmadi"): NextResponse {
  return NextResponse.json({ error: message }, { status: 404 })
}

export function badRequestResponse(message: string, issues?: Record<string, string[]>): NextResponse {
  return NextResponse.json({ error: message, issues }, { status: 400 })
}

export function unauthorizedResponse(message = "Autentifikatsiya talab qilinadi"): NextResponse {
  return NextResponse.json({ error: message }, { status: 401 })
}

export function forbiddenResponse(message = "Ruxsat yo'q"): NextResponse {
  return NextResponse.json({ error: message }, { status: 403 })
}

interface PaginationParams {
  page?: number
  limit?: number
  maxLimit?: number
}

export function getPagination(
  searchParams: URLSearchParams,
  defaults: PaginationParams = {}
): { skip: number; take: number; page: number; limit: number } {
  const maxLimit = defaults.maxLimit ?? 100
  const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10))
  const limit = Math.min(
    maxLimit,
    Math.max(1, parseInt(searchParams.get("limit") || String(defaults.limit ?? 20), 10))
  )

  return {
    skip: (page - 1) * limit,
    take: limit,
    page,
    limit,
  }
}

export function paginatedResponse<T>(
  items: T[],
  total: number,
  page: number,
  limit: number
) {
  return {
    items,
    total,
    page,
    limit,
    hasMore: page * limit < total,
    totalPages: Math.ceil(total / limit),
  }
}

type CrudModel = "contact" | "deal" | "lead" | "task"

interface PrismaModelDelegate {
  findMany: (args: Record<string, unknown>) => Promise<unknown[]>
  findFirst: (args: Record<string, unknown>) => Promise<unknown | null>
  count: (args: Record<string, unknown>) => Promise<number>
  create: (args: Record<string, unknown>) => Promise<unknown>
  update: (args: Record<string, unknown>) => Promise<unknown>
  delete: (args: Record<string, unknown>) => Promise<unknown>
}

interface CrudOptions<T> {
  model: CrudModel
  workspaceIdField?: string
  softDelete?: boolean
  include?: Record<string, unknown>
  select?: Record<string, boolean>
  beforeCreate?: (data: T, ctx: ApiContext) => Promise<T> | T
  afterCreate?: (record: unknown, ctx: ApiContext) => Promise<void>
  beforeUpdate?: (id: string, data: Partial<T>, ctx: ApiContext) => Promise<Partial<T>> | Partial<T>
  afterUpdate?: (record: unknown, ctx: ApiContext) => Promise<void>
  beforeDelete?: (id: string, ctx: ApiContext) => Promise<void>
  afterDelete?: (id: string, ctx: ApiContext) => Promise<void>
}

export function createCrudHandlers<T extends Record<string, unknown>>(
  createSchema: ZodSchema<T>,
  updateSchema: ZodSchema<Partial<T>>,
  options: CrudOptions<T>
) {
  const {
    model,
    workspaceIdField = "workspaceId",
    softDelete = true,
    include,
    select,
    beforeCreate,
    afterCreate,
    beforeUpdate,
    afterUpdate,
    beforeDelete,
    afterDelete,
  } = options

  const prismaModel = (prisma as unknown as Record<string, PrismaModelDelegate>)[model]

  const list = createHandler(async (req, ctx) => {
    const { searchParams } = new URL(req.url)
    const { skip, take, page, limit } = getPagination(searchParams)
    const workspaceId = ctx.auth.workspace!.id

    const where: Record<string, unknown> = {
      [workspaceIdField]: workspaceId,
    }

    if (softDelete) {
      where.deletedAt = null
    }

    const search = searchParams.get("search")
    if (search) {
      where.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { title: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } },
      ]
    }

    const [items, total] = await Promise.all([
      prismaModel.findMany({
        where,
        skip,
        take,
        include,
        select,
        orderBy: { createdAt: "desc" },
      }),
      prismaModel.count({ where }),
    ])

    return successResponse(paginatedResponse(items, total, page, limit))
  })

  const getById = createHandler(async (req, ctx) => {
    const id = ctx.params?.id
    if (!id) return badRequestResponse("ID talab qilinadi")

    const workspaceId = ctx.auth.workspace!.id

    const record = await prismaModel.findFirst({
      where: {
        id,
        [workspaceIdField]: workspaceId,
        ...(softDelete ? { deletedAt: null } : {}),
      },
      include,
    })

    if (!record) return notFoundResponse()

    return successResponse(record)
  })

  const create = createHandler(async (req, ctx) => {
    let data = await parseBody(req, createSchema)
    const workspaceId = ctx.auth.workspace!.id

    if (beforeCreate) {
      data = await beforeCreate(data, ctx)
    }

    const record = await prismaModel.create({
      data: {
        ...data,
        [workspaceIdField]: workspaceId,
      },
      include,
    })

    if (afterCreate) {
      await afterCreate(record, ctx)
    }

    return createdResponse(record)
  })

  const update = createHandler(async (req, ctx) => {
    const id = ctx.params?.id
    if (!id) return badRequestResponse("ID talab qilinadi")

    let data = await parseBody(req, updateSchema)
    const workspaceId = ctx.auth.workspace!.id

    const existing = await prismaModel.findFirst({
      where: {
        id,
        [workspaceIdField]: workspaceId,
        ...(softDelete ? { deletedAt: null } : {}),
      },
    })

    if (!existing) return notFoundResponse()

    if (beforeUpdate) {
      data = await beforeUpdate(id, data, ctx)
    }

    const record = await prismaModel.update({
      where: { id },
      data,
      include,
    })

    if (afterUpdate) {
      await afterUpdate(record, ctx)
    }

    return successResponse(record)
  })

  const remove = createHandler(async (req, ctx) => {
    const id = ctx.params?.id
    if (!id) return badRequestResponse("ID talab qilinadi")

    const workspaceId = ctx.auth.workspace!.id

    const existing = await prismaModel.findFirst({
      where: {
        id,
        [workspaceIdField]: workspaceId,
        ...(softDelete ? { deletedAt: null } : {}),
      },
    })

    if (!existing) return notFoundResponse()

    if (beforeDelete) {
      await beforeDelete(id, ctx)
    }

    if (softDelete) {
      await prismaModel.update({
        where: { id },
        data: { deletedAt: new Date() },
      })
    } else {
      await prismaModel.delete({ where: { id } })
    }

    if (afterDelete) {
      await afterDelete(id, ctx)
    }

    return successResponse({ success: true })
  })

  return { list, getById, create, update, remove }
}
