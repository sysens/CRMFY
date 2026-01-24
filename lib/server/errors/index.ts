export enum ErrorCode {
  VALIDATION_ERROR = "VALIDATION_ERROR",
  AUTHENTICATION_ERROR = "AUTHENTICATION_ERROR",
  AUTHORIZATION_ERROR = "AUTHORIZATION_ERROR",
  NOT_FOUND = "NOT_FOUND",
  CONFLICT = "CONFLICT",
  RATE_LIMIT = "RATE_LIMIT",
  INTERNAL_ERROR = "INTERNAL_ERROR",
  EXTERNAL_SERVICE_ERROR = "EXTERNAL_SERVICE_ERROR",
  DATABASE_ERROR = "DATABASE_ERROR",
}

export interface ErrorDetails {
  field?: string
  message?: string
  [key: string]: unknown
}

export class AppError extends Error {
  public readonly code: ErrorCode
  public readonly statusCode: number
  public readonly isOperational: boolean
  public readonly details?: ErrorDetails[]

  constructor(
    message: string,
    code: ErrorCode,
    statusCode: number,
    isOperational = true,
    details?: ErrorDetails[]
  ) {
    super(message)
    this.code = code
    this.statusCode = statusCode
    this.isOperational = isOperational
    this.details = details
    Object.setPrototypeOf(this, AppError.prototype)
    Error.captureStackTrace(this, this.constructor)
  }

  toJSON() {
    return {
      error: {
        code: this.code,
        message: this.message,
        details: this.details,
      },
    }
  }
}

export class ValidationError extends AppError {
  constructor(message: string, details?: ErrorDetails[]) {
    super(message, ErrorCode.VALIDATION_ERROR, 400, true, details)
    Object.setPrototypeOf(this, ValidationError.prototype)
  }
}

export class AuthenticationError extends AppError {
  constructor(message: string = "Authentication required") {
    super(message, ErrorCode.AUTHENTICATION_ERROR, 401)
    Object.setPrototypeOf(this, AuthenticationError.prototype)
  }
}

export class AuthorizationError extends AppError {
  constructor(message: string = "Access denied") {
    super(message, ErrorCode.AUTHORIZATION_ERROR, 403)
    Object.setPrototypeOf(this, AuthorizationError.prototype)
  }
}

export class NotFoundError extends AppError {
  constructor(resource: string = "Resource", id?: string) {
    const message = id ? `${resource} with id '${id}' not found` : `${resource} not found`
    super(message, ErrorCode.NOT_FOUND, 404)
    Object.setPrototypeOf(this, NotFoundError.prototype)
  }
}

export class ConflictError extends AppError {
  constructor(message: string, details?: ErrorDetails[]) {
    super(message, ErrorCode.CONFLICT, 409, true, details)
    Object.setPrototypeOf(this, ConflictError.prototype)
  }
}

export class RateLimitError extends AppError {
  public readonly retryAfter?: number

  constructor(message: string = "Too many requests", retryAfter?: number) {
    super(message, ErrorCode.RATE_LIMIT, 429)
    this.retryAfter = retryAfter
    Object.setPrototypeOf(this, RateLimitError.prototype)
  }
}

export class InternalError extends AppError {
  constructor(message: string = "Internal server error") {
    super(message, ErrorCode.INTERNAL_ERROR, 500, false)
    Object.setPrototypeOf(this, InternalError.prototype)
  }
}

export class ExternalServiceError extends AppError {
  public readonly service: string

  constructor(service: string, message: string) {
    super(`${service}: ${message}`, ErrorCode.EXTERNAL_SERVICE_ERROR, 502)
    this.service = service
    Object.setPrototypeOf(this, ExternalServiceError.prototype)
  }
}

export class DatabaseError extends AppError {
  constructor(message: string = "Database operation failed") {
    super(message, ErrorCode.DATABASE_ERROR, 500, false)
    Object.setPrototypeOf(this, DatabaseError.prototype)
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError
}

export function handleError(error: unknown): { statusCode: number; body: object } {
  if (isAppError(error)) {
    return {
      statusCode: error.statusCode,
      body: error.toJSON(),
    }
  }

  const message = error instanceof Error ? error.message : "An unexpected error occurred"
  const internalError = new InternalError(message)
  
  return {
    statusCode: internalError.statusCode,
    body: internalError.toJSON(),
  }
}

import { NextResponse } from "next/server"
import { logger } from "../logger"

export type ApiHandler<T = unknown> = () => Promise<T>

export async function withErrorHandler<T>(
  handler: ApiHandler<T>,
  context?: string
): Promise<NextResponse> {
  try {
    const result = await handler()
    return NextResponse.json(result)
  } catch (error) {
    if (isAppError(error)) {
      if (!error.isOperational) {
        logger.error({ err: error, context }, "Non-operational error occurred")
      }
      return NextResponse.json(error.toJSON(), { status: error.statusCode })
    }

    logger.error({ err: error, context }, "Unhandled error in API route")
    const { statusCode, body } = handleError(error)
    return NextResponse.json(body, { status: statusCode })
  }
}

export async function withErrorHandlerAndData<T>(
  handler: ApiHandler<T>,
  context?: string
): Promise<{ data: T | null; error: NextResponse | null }> {
  try {
    const data = await handler()
    return { data, error: null }
  } catch (error) {
    if (isAppError(error)) {
      if (!error.isOperational) {
        logger.error({ err: error, context }, "Non-operational error occurred")
      }
      return { 
        data: null, 
        error: NextResponse.json(error.toJSON(), { status: error.statusCode }) 
      }
    }

    logger.error({ err: error, context }, "Unhandled error in API route")
    const { statusCode, body } = handleError(error)
    return { data: null, error: NextResponse.json(body, { status: statusCode }) }
  }
}
