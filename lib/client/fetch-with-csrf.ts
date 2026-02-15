"use client"

import { getAuthToken } from "@/lib/client/api"

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"])

export async function fetchWithCsrf(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const method = (init.method ?? "GET").toUpperCase()
  const headers = new Headers(init.headers)

  if (MUTATING_METHODS.has(method) && !headers.has("x-csrf-token")) {
    const token = await getAuthToken()
    if (token) {
      headers.set("x-csrf-token", token)
    }
  }

  return fetch(input, {
    ...init,
    credentials: init.credentials ?? "include",
    headers,
  })
}

