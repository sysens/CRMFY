"use client"

import { clearCsrfToken, getAuthToken } from "@/lib/client/api"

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

  let response = await fetch(input, {
    ...init,
    credentials: init.credentials ?? "include",
    headers,
  })

  if (!isMutatingRequest || !(await isCsrfFailure(response))) {
    return response
  }

  clearCsrfToken()
  const retryHeaders = new Headers(headers)
  retryHeaders.delete("x-csrf-token")

  const refreshedToken = await getAuthToken()
  if (refreshedToken) {
    retryHeaders.set("x-csrf-token", refreshedToken)
  }

  response = await fetch(input, {
    ...init,
    credentials: init.credentials ?? "include",
    headers: retryHeaders,
  })

  return response
}
