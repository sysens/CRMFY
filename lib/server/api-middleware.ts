import { NextRequest, NextResponse } from "next/server"
import * as Sentry from "@sentry/nextjs"
import { logger } from "./logger"
import {
  AppError,
  isAppError,
  ValidationError,
  UnauthorizedError,
  ForbiddenError,
  NotFoundError,
  RateLimitError,
  InternalError,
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
    // Log non-critical errors as warnings
    logger.warn({
      type: "api_error",
      requestId: reqId,
      context,
      code: error.code,
      message: error.message,
    })

    // Only capture 5xx errors in Sentry
    if (error.statusCode >= 500) {
      Sentry.captureException(error, {
        tags: { requestId: reqId, context },
      })
    }

    return NextResponse.json(
      {
        error: {
          code: error.code,
          message: error.message,
          details: error.meta,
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
        code: "INTERNAL_ERROR",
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
  UnauthorizedError as AuthenticationError,
  ForbiddenError as AuthorizationError,
  NotFoundError, 
  RateLimitError,
  InternalError,
  isAppError,
}
