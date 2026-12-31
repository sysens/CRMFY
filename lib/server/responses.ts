/**
 * ============================================
 * UNIFIED API RESPONSE UTILITIES
 * ============================================
 * 
 * Bu fayl barcha response utility'larni birlashtiradi.
 * Quyidagi fayllar deprecated hisoblanadi:
 * - lib/server/api-response.ts
 * - lib/server/api-utils.ts (faqat response qismi)
 * - lib/server/response.ts
 * 
 * Ishlatish:
 * import { success, unauthorized, handleApiError } from "@/lib/server/responses"
 */

import { NextResponse } from "next/server"
import { ZodError } from "zod"
import {
  PrismaClientInitializationError,
  PrismaClientKnownRequestError,
} from "@prisma/client/runtime/client"
import { apiErrorText, localizedErrorBody, missingPermissionCode } from "@/lib/shared/api-error-text"
import { isDatabaseConnectionFailure } from "./db/connection-errors"
import { logger } from "./logger"

export type ApiErrorCode =
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "BAD_REQUEST"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "INTERNAL_ERROR"
  | "VALIDATION_ERROR"
  | "DATABASE_ERROR"
  | "NO_WORKSPACE"
  | "MODULE_DISABLED"

export interface ApiErrorResponse {
  error: string
  code?: ApiErrorCode
  issues?: Record<string, string[]>
  /** Yetishmayotgan ruxsat kodi, masalan "inbox:create" */
  permission?: string
}

export class ApiError extends Error {
  constructor(
    public statusCode: number,
    message: string,
    public code?: ApiErrorCode,
    public issues?: Record<string, string[]>
  ) {
    super(message)
    this.name = "ApiError"
  }
}

function createErrorResponse(
  message: string,
  status: number,
  code?: ApiErrorCode,
  issues?: Record<string, string[]>
): NextResponse<ApiErrorResponse> {
  return NextResponse.json(
    { error: apiErrorText(message, status), code, issues, permission: missingPermissionCode(message) },
    { status }
  )
}

/** Route'ning o'zi yozgan xato javobidagi inglizcha sababni o'zbekchaga almashtiradi */
export async function localizeErrorResponse(response: NextResponse): Promise<NextResponse> {
  const body = await localizedErrorBody(response)
  return body ? NextResponse.json(body, response) : response
}

export function success<T>(data: T, status = 200): NextResponse<T> {
  return NextResponse.json(data, { status })
}

export function created<T>(data: T): NextResponse<T> {
  return NextResponse.json(data, { status: 201 })
}

export function noContent(): NextResponse {
  return new NextResponse(null, { status: 204 })
}

export function unauthorized(message = "Autentifikatsiya talab qilinadi"): NextResponse<ApiErrorResponse> {
  return createErrorResponse(message, 401, "UNAUTHORIZED")
}

export function forbidden(message = "Ruxsat yo'q"): NextResponse<ApiErrorResponse> {
  return createErrorResponse(message, 403, "FORBIDDEN")
}

export function moduleDisabled(moduleLabel: string): NextResponse<ApiErrorResponse> {
  return createErrorResponse(
    `"${moduleLabel}" moduli bu ish maydoni uchun yoqilmagan. Sozlamalar → Modullar va lokalizatsiya bo'limidan yoqing.`,
    403,
    "MODULE_DISABLED"
  )
}

export function notFound(message = "Topilmadi"): NextResponse<ApiErrorResponse> {
  return createErrorResponse(message, 404, "NOT_FOUND")
}

export function badRequest(
  message = "Noto'g'ri so'rov",
  issues?: Record<string, unknown> | Record<string, string[]>
): NextResponse<ApiErrorResponse> {
  return createErrorResponse(message, 400, "BAD_REQUEST", issues as Record<string, string[]> | undefined)
}

export function conflict(message = "Konflikt"): NextResponse<ApiErrorResponse> {
  return createErrorResponse(message, 409, "CONFLICT")
}

export function rateLimited(retryAfterSeconds?: number): NextResponse<ApiErrorResponse> {
  const message = retryAfterSeconds
    ? `So'rovlar soni oshib ketdi. ${retryAfterSeconds} soniyadan keyin qayta urinib ko'ring.`
    : "So'rovlar soni oshib ketdi. Keyinroq qayta urinib ko'ring."
  return createErrorResponse(message, 429, "RATE_LIMITED")
}

export function internalError(message = "Server xatosi"): NextResponse<ApiErrorResponse> {
  return createErrorResponse(message, 500, "INTERNAL_ERROR")
}

export function noWorkspace(): NextResponse<ApiErrorResponse> {
  return createErrorResponse("Ish maydoni tanlanmagan", 400, "NO_WORKSPACE")
}

export function validationError(error: ZodError): NextResponse<ApiErrorResponse> {
  const issues: Record<string, string[]> = {}
  error.issues.forEach((err) => {
    const path = err.path.join(".")
    if (!issues[path]) issues[path] = []
    issues[path].push(err.message)
  })
  return createErrorResponse("Validatsiya xatosi", 400, "VALIDATION_ERROR", issues)
}

function isPrismaKnownRequestError(error: unknown): error is PrismaClientKnownRequestError {
  return (
    error instanceof PrismaClientKnownRequestError ||
    (typeof error === "object" &&
      error !== null &&
      "code" in error &&
      typeof (error as { code?: unknown }).code === "string" &&
      "clientVersion" in error)
  )
}

function isPrismaInitializationError(error: unknown): error is PrismaClientInitializationError {
  return (
    error instanceof PrismaClientInitializationError ||
    (typeof error === "object" &&
      error !== null &&
      "message" in error &&
      typeof (error as { message?: unknown }).message === "string" &&
      ((error as { errorCode?: unknown }).errorCode === "P1001" ||
        (error as { message?: string }).message?.includes("database") === true))
  )
}

export function handleApiError(error: unknown, context?: string): NextResponse<ApiErrorResponse> {
  if (error instanceof ApiError) {
    return createErrorResponse(error.message, error.statusCode, error.code, error.issues)
  }

  if (error instanceof ZodError) {
    return validationError(error)
  }

  if (isDatabaseConnectionFailure(error)) {
    logger.error({ err: error, context }, "Database connection failed")
    return createErrorResponse("Ma'lumotlar bazasiga ulanib bo'lmadi", 503, "DATABASE_ERROR")
  }

  if (isPrismaKnownRequestError(error)) {
    switch (error.code) {
      case "P2002":
        return conflict("Bu yozuv allaqachon mavjud")
      case "P2025":
        return notFound("Yozuv topilmadi")
      case "P2003":
        return badRequest("Bog'liq yozuv topilmadi")
      default:
        logger.error({ err: error, context, code: error.code }, "Prisma error")
        return createErrorResponse("Ma'lumotlar bazasi xatosi", 500, "DATABASE_ERROR")
    }
  }

  if (isPrismaInitializationError(error)) {
    logger.error({ err: error, context }, "Database connection failed")
    return createErrorResponse(
      "Ma'lumotlar bazasiga ulanib bo'lmadi",
      503,
      "DATABASE_ERROR"
    )
  }

  if (error instanceof Error) {
    logger.error({ err: error, context }, "API error")

    if (error.message.toLowerCase().includes("unauthorized")) {
      return unauthorized()
    }
    if (error.message.toLowerCase().includes("forbidden")) {
      return forbidden()
    }
    if (error.message.toLowerCase().includes("not found")) {
      return notFound()
    }

    if (process.env.NODE_ENV === "development") {
      return createErrorResponse(error.message, 500, "INTERNAL_ERROR")
    }
  }

  logger.error({ err: error, context }, "Unexpected API error")
  return internalError()
}

interface PaginationMeta {
  page: number
  limit: number
  total: number
  hasMore: boolean
  totalPages: number
}

export function paginatedSuccess<T>(
  items: T[],
  total: number,
  page: number,
  limit: number
): NextResponse<{ items: T[] } & PaginationMeta> {
  return success({
    items,
    total,
    page,
    limit,
    hasMore: page * limit < total,
    totalPages: Math.ceil(total / limit),
  })
}

export function streamResponse(
  stream: ReadableStream,
  contentType = "text/csv"
): NextResponse {
  return new NextResponse(stream, {
    headers: {
      "Content-Type": contentType,
      "Transfer-Encoding": "chunked",
    },
  })
}

export function jsonError(
  message: string,
  status: number,
  code?: ApiErrorCode,
  issues?: Record<string, unknown>
): NextResponse<ApiErrorResponse> {
  return createErrorResponse(message, status, code, issues as Record<string, string[]> | undefined)
}

export function jsonSuccess<T>(
  data?: T,
  status: number = 200
): NextResponse<T | { success: boolean }> {
  if (data === undefined) {
    return NextResponse.json({ success: true }, { status })
  }
  return NextResponse.json(data, { status })
}

export function databaseError(error?: unknown): NextResponse<ApiErrorResponse> {
  if (error) {
    const dbError = error as { code?: string; message?: string }
    if (
      dbError.code === "P1001" ||
      dbError.message?.includes("Can't reach database") ||
      isDatabaseConnectionFailure(error)
    ) {
      logger.error({ err: error }, "Database connection failed")
      return jsonError("Ma'lumotlar bazasiga ulanib bo'lmadi. Keyinroq qayta urinib ko'ring.", 503, "DATABASE_ERROR")
    }
    logger.error({ err: error }, "Database error")
  }
  return jsonError("Ma'lumotlar bazasi xatosi", 500, "DATABASE_ERROR")
}

export function requireWorkspace(auth: { workspace: unknown } | null): auth is { workspace: NonNullable<unknown> } {
  return auth !== null && auth.workspace !== null
}

export function tooManyRequests(message = "So'rovlar soni oshib ketdi"): NextResponse<ApiErrorResponse> {
  return createErrorResponse(message, 429)
}

export function withErrorHandling<T extends (...args: unknown[]) => Promise<NextResponse>>(
  handler: T
): T {
  return (async (...args: unknown[]) => {
    try {
      return await handler(...args)
    } catch (error) {
      return handleApiError(error)
    }
  }) as T
}
