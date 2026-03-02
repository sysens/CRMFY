/**
 * Fetch with CSRF + Timeout Utility
 *
 * Mutatsiya so'rovlari uchun CSRF tokenni avtomatik qo'shadi va timeoutni boshqaradi.
 */

import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"

interface FetchWithCsrfTimeoutOptions extends RequestInit {
  timeout?: number
}

export async function fetchWithCsrfTimeout(
  url: string,
  options: FetchWithCsrfTimeoutOptions = {},
): Promise<Response> {
  const { timeout = 30000, ...fetchOptions } = options

  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), timeout)

  try {
    const response = await fetchWithCsrf(url, {
      ...fetchOptions,
      signal: controller.signal,
    })
    clearTimeout(timeoutId)
    return response
  } catch (error) {
    clearTimeout(timeoutId)

    if ((error as Error).name === "AbortError") {
      throw new Error("So'rov juda uzoq davom etdi. Iltimos qaytadan urinib ko'ring.")
    }

    throw error
  }
}
