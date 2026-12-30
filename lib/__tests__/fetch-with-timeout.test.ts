import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { fetchWithTimeout } from '@/lib/utils/fetchWithTimeout'

describe('fetchWithTimeout', () => {
  beforeEach(() => {
    // Javob bermaydigan server: so'rov faqat signal orqali tugaydi
    vi.stubGlobal('fetch', vi.fn((_url: string, { signal }: RequestInit) =>
      new Promise((_, reject) => {
        const abort = () => reject(new DOMException('Aborted', 'AbortError'))
        if (signal?.aborted) abort()
        signal?.addEventListener('abort', abort)
      })
    ))
  })

  afterEach(() => vi.unstubAllGlobals())

  it("chaqiruvchi bekor qilsa so'rov to'xtaydi va xato AbortError bo'lib qoladi", async () => {
    const controller = new AbortController()
    const pending = fetchWithTimeout('/api/tasks', { signal: controller.signal })
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    await expect(fetchWithTimeout('/api/tasks', { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
  })

  it("kutish vaqti tugasa tushunarli xato beradi", async () => {
    const { signal } = new AbortController()
    await expect(fetchWithTimeout('/api/tasks', { timeout: 5, signal })).rejects.toThrow('juda uzoq davom etdi')
  })
})
