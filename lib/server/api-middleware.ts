import { NextRequest, NextResponse } from "next/server"
import * as Sentry from "@sentry/nextjs"
import { logger } from "./logger"
import {
  AppError,
  isAppError,
  ValidationError,
  AuthenticationError,
  AuthorizationError,
  NotFoundError,
  RateLimitError,
  InternalError,
  ErrorCode,
} from "./errors"

export interface ErrorResponse {
  error: {
    code: string
    message: string
    details?: unknown
    requestId?: string
  }
}

function generateRequestId(): string {
  return `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`
}

export function handleApiError(
  error: unknown,
  context?: string,
  requestId?: string
): NextResponse<ErrorResponse> {
  const reqId = requestId || generateRequestId()

  if (isAppError(error)) {
    if (!error.isOperational) {
      logger.error({
        type: "non_operational_error",
        requestId: reqId,
        context,
        error: error.message,
        code: error.code,
        stack: error.stack,
      })
      Sentry.captureException(error, {
        tags: { requestId: reqId, context },
      })
    } else {
      logger.warn({
        type: "operational_error",
        requestId: reqId,
        context,
        code: error.code,
        message: error.message,
      })
    }

    return NextResponse.json(
      {
        error: {
          code: error.code,
          message: error.message,
          details: error.details,
          requestId: reqId,
        },
      },
      { status: error.statusCode }
    )
  }

  const message = error instanceof Error ? error.message : "An unexpected error occurred"
  const stack = error instanceof Error ? error.stack : undefined

  logger.error({
    type: "unhandled_error",
    requestId: reqId,
    context,
    error: message,
    stack,
  })

  Sentry.captureException(error, {
    tags: { requestId: reqId, context },
  })

  return NextResponse.json(
    {
      error: {
        code: ErrorCode.INTERNAL_ERROR,
        message: process.env.NODE_ENV === "production" 
          ? "An unexpected error occurred" 
          : message,
        requestId: reqId,
      },
    },
    { status: 500 }
  )
}

type ApiHandler<T = unknown> = (
  req: NextRequest,
  context?: { params?: Record<string, string> }
) => Promise<NextResponse<T>>

export function withErrorHandler<T>(
  handler: ApiHandler<T>,
  handlerName?: string
): ApiHandler<T | ErrorResponse> {
  return async (req, context) => {
    const requestId = generateRequestId()
    const startTime = Date.now()

    try {
      const response = await handler(req, context)
      
      const duration = Date.now() - startTime
      if (duration > 5000) {
        logger.warn({
          type: "slow_request",
          requestId,
          handler: handlerName,
          method: req.method,
          url: req.url,
          duration,
        })
      }

      return response
    } catch (error) {
      return handleApiError(error, handlerName, requestId)
    }
  }
}

export function withRequestLogging<T>(
  handler: ApiHandler<T>,
  handlerName?: string
): ApiHandler<T> {
  return async (req, context) => {
    const requestId = generateRequestId()
    const startTime = Date.now()

    logger.info({
      type: "request_start",
      requestId,
      handler: handlerName,
      method: req.method,
      url: req.url,
    })

    try {
      const response = await handler(req, context)
      const duration = Date.now() - startTime

      logger.info({
        type: "request_complete",
        requestId,
        handler: handlerName,
        method: req.method,
        url: req.url,
        status: response.status,
        duration,
      })

      return response
    } catch (error) {
      const duration = Date.now() - startTime

      logger.error({
        type: "request_error",
        requestId,
        handler: handlerName,
        method: req.method,
        url: req.url,
        duration,
        error: error instanceof Error ? error.message : String(error),
      })

      throw error
    }
  }
}

export function createApiHandler<T>(
  handler: ApiHandler<T>,
  options?: {
    name?: string
    logging?: boolean
  }
): ApiHandler<T | ErrorResponse> {
  const { name, logging = false } = options || {}
  
  let wrappedHandler = handler as ApiHandler<T | ErrorResponse>
  
  if (logging) {
    wrappedHandler = withRequestLogging(wrappedHandler, name) as ApiHandler<T | ErrorResponse>
  }
  
  wrappedHandler = withErrorHandler(wrappedHandler, name)
  
  return wrappedHandler
}

export { 
  AppError, 
  ValidationError, 
  AuthenticationError, 
  AuthorizationError, 
  NotFoundError, 
  RateLimitError,
  InternalError,
  ErrorCode,
  isAppError,
}
