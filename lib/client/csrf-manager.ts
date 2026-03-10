/**
 * CSRF Token Manager with retry logic
 */

const MAX_RETRY_ATTEMPTS = 3
const RETRY_DELAYS = [1000, 2000, 4000] // Exponential backoff

export interface CsrfTokenResult {
  token: string | null
  error: string | null
  retryCount: number
}

export async function fetchCsrfTokenWithRetry(
  attempt: number = 0
): Promise<CsrfTokenResult> {
  try {
    const res = await fetch('/api/auth/csrf', {
      cache: 'no-store',
      credentials: 'same-origin',
      headers: {
        'cache-control': 'no-store',
      },
    })
    
    if (res.ok) {
      const data = await res.json()
      return {
        token: data.csrfToken,
        error: null,
        retryCount: attempt
      }
    }

    // Server error, retry if attempts remaining
    if (attempt < MAX_RETRY_ATTEMPTS - 1) {
      await new Promise(resolve => setTimeout(resolve, RETRY_DELAYS[attempt]))
      return fetchCsrfTokenWithRetry(attempt + 1)
    }

    return {
      token: null,
      error: 'Server xatosi. Sahifani yangilang.',
      retryCount: attempt
    }
  } catch (error) {
    // Network error, retry if attempts remaining
    if (attempt < MAX_RETRY_ATTEMPTS - 1) {
      await new Promise(resolve => setTimeout(resolve, RETRY_DELAYS[attempt]))
      return fetchCsrfTokenWithRetry(attempt + 1)
    }

    return {
      token: null,
      error: 'Tarmoq xatosi. Internet aloqangizni tekshiring.',
      retryCount: attempt
    }
  }
}
