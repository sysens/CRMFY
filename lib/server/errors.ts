import { ZodIssue } from "zod"
import { NextResponse } from "next/server"
import { logger } from "./logger"

export class AppError extends Error {
  public readonly code: string
  public readonly statusCode: number
  public readonly meta?: Record<string, unknown>

  constructor(
    message: string,
    code: string,
    statusCode: number = 500,
    meta?: Record<string, unknown>
  ) {
    super(message)
    this.name = "AppError"
    this.code = code
    this.statusCode = statusCode
    this.meta = meta

    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, this.constructor)
    }
  }

  toJSON() {
    return {
      error: this.message,
      code: this.code,
      ...(this.meta && { meta: this.meta }),
    }
  }

  toResponse() {
    return NextResponse.json(this.toJSON(), { status: this.statusCode })
  }
}

export class NotFoundError extends AppError {
  constructor(resource: string, id?: string) {
    super(
      id ? `${resource} not found: ${id}` : `${resource} not found`,
      "NOT_FOUND",
      404,
      { resource, id }
    )
    this.name = "NotFoundError"
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Unauthorized") {
    super(message, "UNAUTHORIZED", 401)
    this.name = "UnauthorizedError"
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "Access denied") {
    super(message, "FORBIDDEN", 403)
    this.name = "ForbiddenError"
  }
}

export class ValidationError extends AppError {
  public readonly issues: ZodIssue[]

  constructor(issues: ZodIssue[], message = "Validation failed") {
    super(message, "VALIDATION_ERROR", 400, { issues })
    this.name = "ValidationError"
    this.issues = issues
  }
}

export class ConflictError extends AppError {
  constructor(message: string, resource?: string) {
    super(message, "CONFLICT", 409, resource ? { resource } : undefined)
    this.name = "ConflictError"
  }
}

export class RateLimitError extends AppError {
  public readonly retryAfter?: number

  constructor(message = "Too many requests", retryAfter?: number) {
    super(message, "RATE_LIMITED", 429, retryAfter ? { retryAfter } : undefined)
    this.name = "RateLimitError"
    this.retryAfter = retryAfter
  }

  override toResponse() {
    const response = NextResponse.json(this.toJSON(), { status: this.statusCode })
    if (this.retryAfter) {
      response.headers.set("Retry-After", String(this.retryAfter))
    }
    return response
  }
}

export class BadRequestError extends AppError {
  constructor(message: string, meta?: Record<string, unknown>) {
    super(message, "BAD_REQUEST", 400, meta)
    this.name = "BadRequestError"
  }
}

export class InternalError extends AppError {
  constructor(message = "Internal server error") {
    super(message, "INTERNAL_ERROR", 500)
    this.name = "InternalError"
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(service: string) {
    super(`Service unavailable: ${service}`, "SERVICE_UNAVAILABLE", 503, { service })
    this.name = "ServiceUnavailableError"
  }
}

export function handleError(error: unknown): NextResponse {
  if (error instanceof AppError) {
    return error.toResponse()
  }

  logger.error({ err: error }, "[Unhandled Error]")

  return NextResponse.json(
    { error: "Internal server error", code: "INTERNAL_ERROR" },
    { status: 500 }
  )
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError
}
