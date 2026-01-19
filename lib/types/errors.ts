export interface PrismaError extends Error {
  code?: string
  meta?: Record<string, unknown>
}

export interface ApiErrorResponse {
  error: string
  code?: string
  issues?: Record<string, unknown>
}

export function isPrismaError(error: unknown): error is PrismaError {
  return (
    error instanceof Error &&
    typeof (error as PrismaError).code === "string"
  )
}

export function isDatabaseConnectionError(error: unknown): boolean {
  if (!isPrismaError(error)) return false
  return (
    error.code === "P1001" ||
    error.message?.includes("Can't reach database") ||
    error.message?.includes("Connection refused")
  )
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message
  }
  if (typeof error === "string") {
    return error
  }
  return "An unknown error occurred"
}
