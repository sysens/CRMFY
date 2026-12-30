/**
 * Fetch with Timeout Utility
 * 
 * Network timeout bilan fetch wrapper
 */

interface FetchWithTimeoutOptions extends RequestInit {
  timeout?: number
}

export async function fetchWithTimeout(
  url: string,
  options: FetchWithTimeoutOptions = {}
): Promise<Response> {
  const { timeout = 30000, signal, ...fetchOptions } = options

  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), timeout)
  if (signal?.aborted) controller.abort()
  signal?.addEventListener('abort', () => controller.abort(), { once: true })

  try {
    const response = await fetch(url, {
      ...fetchOptions,
      signal: controller.signal,
    })
    clearTimeout(timeoutId)
    return response
  } catch (error) {
    clearTimeout(timeoutId)
    
    // Chaqiruvchining o'zi bekor qilgan so'rov — kutish vaqti tugagani emas
    if ((error as Error).name === 'AbortError' && !signal?.aborted) {
      throw new Error('So\'rov juda uzoq davom etdi. Iltimos qaytadan urinib ko\'ring.')
    }
    
    throw error
  }
}
