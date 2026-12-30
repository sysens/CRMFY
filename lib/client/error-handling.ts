"use client"

import { toast } from "sonner"
import { t } from "@/lib/i18n"

/**
 * api.request toast chiqarmaydi, shuning uchun 401/403 sababi ham shu yerdan ko'rsatiladi.
 * TypeError — tarmoq uzilganda fetch beradigan inglizcha "Failed to fetch": o'rniga sahifa matni chiqadi.
 */
export function resolveErrorToastMessage(error: unknown, fallback: string): string {
  return error instanceof Error && !(error instanceof TypeError) && error.message ? error.message : fallback
}

/** Chaqiruvchilar `error.message` ni ko'rsatadi: brauzerning inglizcha tarmoq xatosi (TypeError) shu yerda tarjima qilinadi */
export async function fetchWithNetworkError(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init)
  } catch (error) {
    if (!(error instanceof TypeError)) throw error
    throw new TypeError("Internet aloqasi yo'q yoki server javob bermayapti. Birozdan keyin qayta urinib ko'ring.", { cause: error })
  }
}

export interface ApiErrorResponse {
  error: string
  issues?: Record<string, string[]>
}

export class ClientApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public issues?: Record<string, string[]>
  ) {
    super(message)
    this.name = "ClientApiError"
  }

  static isApiError(error: unknown): error is ClientApiError {
    return error instanceof ClientApiError
  }
}

export function getErrorMessage(error: unknown): string {
  if (ClientApiError.isApiError(error)) {
    return error.message
  }

  if (error instanceof Error) {
    if (error.message.includes("Failed to fetch") || error.message.includes("NetworkError")) {
      return t("errors.networkError")
    }
    if (error.message.includes("timeout")) {
      return t("errors.networkError")
    }
    return error.message
  }

  if (typeof error === "string") {
    return error
  }

  return t("errors.unknownError")
}

export function showErrorToast(error: unknown, context?: string) {
  const message = getErrorMessage(error)
  
  if (ClientApiError.isApiError(error) && error.issues) {
    const issueMessages = Object.entries(error.issues)
      .map(([field, messages]) => `${field}: ${messages.join(", ")}`)
      .join("\n")
    
    toast.error(message, {
      description: issueMessages,
    })
  } else {
    toast.error(context ? `${context}: ${message}` : message)
  }
}

export function showSuccessToast(message: string) {
  toast.success(message)
}

export function showInfoToast(message: string) {
  toast.info(message)
}

export function showWarningToast(message: string) {
  toast.warning(message)
}

type AsyncFn<T> = () => Promise<T>

interface TryCatchOptions {
  showError?: boolean
  errorContext?: string
  onError?: (error: unknown) => void
}

export async function tryCatch<T>(
  fn: AsyncFn<T>,
  options: TryCatchOptions = {}
): Promise<T | null> {
  const { showError = true, errorContext, onError } = options

  try {
    return await fn()
  } catch (error) {
    if (showError) {
      showErrorToast(error, errorContext)
    }
    onError?.(error)
    return null
  }
}

export async function handleApiResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const data = await response.json().catch(() => ({ error: t("errors.serverError") }))
    throw new ClientApiError(
      data.error || t("errors.serverError"),
      response.status,
      data.issues
    )
  }

  return response.json()
}

export function formatValidationErrors(issues: Record<string, string[]>): string {
  return Object.entries(issues)
    .map(([field, messages]) => {
      const fieldLabel = field.split(".").pop() || field
      return `• ${fieldLabel}: ${messages.join(", ")}`
    })
    .join("\n")
}
