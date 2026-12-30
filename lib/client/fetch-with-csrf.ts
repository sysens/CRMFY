"use client"

import { clearCsrfToken, getAuthToken } from "@/lib/client/api"
import { fetchWithNetworkError } from "@/lib/client/error-handling"
import { redirectIfSessionExpired } from "@/lib/client/session-expired"
import { localizedErrorBody } from "@/lib/shared/api-error-text"

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"])

async function isCsrfFailure(response: Response): Promise<boolean> {
  if (response.status !== 403) {
    return false
  }

  try {
    const data = await response.clone().json() as { error?: string }
    return typeof data.error === "string" && data.error.toLowerCase().includes("csrf")
  } catch {
    return false
  }
}

/** Chaqiruvchi `error` ni to'g'ridan-to'g'ri ko'rsatadi: inglizcha sabab shu yerda almashtiriladi */
async function withUzbekError(response: Response): Promise<Response> {
  const body = await localizedErrorBody(response)
  // Statik Response.json emas: u Safari 16 da yo'q
  return body ? new Response(JSON.stringify(body), response) : response
}

export async function fetchWithCsrf(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const method = (init.method ?? "GET").toUpperCase()
  const headers = new Headers(init.headers)
  const isMutatingRequest = MUTATING_METHODS.has(method)

  if (isMutatingRequest && !headers.has("x-csrf-token")) {
    const token = await getAuthToken()
    if (token) {
      headers.set("x-csrf-token", token)
    }
  }

  let response = await fetchWithNetworkError(input, {
    ...init,
    credentials: init.credentials ?? "include",
    headers,
  })

  if (!isMutatingRequest || !(await isCsrfFailure(response))) {
    if (response.status === 401) void redirectIfSessionExpired()
    return withUzbekError(response)
  }

  clearCsrfToken()
  const retryHeaders = new Headers(headers)
  retryHeaders.delete("x-csrf-token")

  const refreshedToken = await getAuthToken()
  if (refreshedToken) {
    retryHeaders.set("x-csrf-token", refreshedToken)
  }

  response = await fetchWithNetworkError(input, {
    ...init,
    credentials: init.credentials ?? "include",
    headers: retryHeaders,
  })

  if (response.status === 401) void redirectIfSessionExpired()
  return withUzbekError(response)
}
