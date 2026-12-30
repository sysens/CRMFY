import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { fetchWithCsrf } = vi.hoisted(() => ({ fetchWithCsrf: vi.fn() }))

vi.mock('@/lib/client/fetch-with-csrf', () => ({ fetchWithCsrf }))
vi.mock('@/lib/client/storage-sync', () => ({ broadcastLogin: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }))
vi.mock('@sentry/nextjs', () => ({
  addBreadcrumb: vi.fn(),
  captureException: vi.fn(),
  captureMessage: vi.fn(),
}))

import { STORAGE_KEY_LOGIN_EMAIL, STORAGE_KEY_REMEMBER_ME } from '../constants'
import { useLoginForm } from '../hooks/useLoginForm'
import { useLoginSubmit } from '../hooks/useLoginSubmit'
import { useRetryTimer } from '../hooks/useRetryTimer'

const submitEvent = { preventDefault: vi.fn() } as unknown as React.FormEvent

function renderSubmit() {
  const onAddAttempt = vi.fn()
  const onSetRetryAfter = vi.fn()
  const { result } = renderHook(() =>
    useLoginSubmit({
      csrfToken: 'token',
      csrfError: false,
      isOnline: true,
      localBlocked: false,
      retryAfter: 0,
      returnUrl: '/dashboard',
      onAddAttempt,
      onClearAttempts: vi.fn(),
      onSetRetryAfter,
    })
  )
  return { result, onAddAttempt, onSetRetryAfter }
}

describe('useRetryTimer', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("fon tabida taymer sekinlasa ham haqiqiy qolgan vaqtni ko'rsatadi", () => {
    const { result } = renderHook(() => useRetryTimer())

    act(() => result.current.setRetryAfter(60))
    expect(result.current.retryAfter).toBe(60)

    // Tab 50 soniya "uxladi": interval bir marta ham ishlamadi, soat esa o'tdi.
    vi.setSystemTime(Date.now() + 50_000)
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(result.current.retryAfter).toBe(9)

    act(() => {
      vi.advanceTimersByTime(9000)
    })
    expect(result.current.retryAfter).toBe(0)
  })
})

describe('useLoginForm', () => {
  beforeEach(() => {
    // Node 25+ o'zining localStorage'i jsdom'nikini yopib qo'yadi
    const storage = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => void storage.set(key, value),
      removeItem: (key: string) => void storage.delete(key),
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('email faqat "Meni eslab qol" belgilanganda saqlanadi', async () => {
    const { result } = renderHook(() => useLoginForm())

    act(() => result.current.setFormData({ email: 'user@example.com', password: '', rememberMe: true }))
    await waitFor(() => expect(localStorage.getItem(STORAGE_KEY_LOGIN_EMAIL)).toBe('user@example.com'))

    act(() => result.current.setFormData((current) => ({ ...current, rememberMe: false })))
    await waitFor(() => expect(localStorage.getItem(STORAGE_KEY_LOGIN_EMAIL)).toBeNull())
  })

  it("saqlangan email formaga qo'yiladi va o'chib ketmaydi", () => {
    localStorage.setItem(STORAGE_KEY_LOGIN_EMAIL, 'user@example.com')
    localStorage.setItem(STORAGE_KEY_REMEMBER_ME, 'true')

    const { result } = renderHook(() => useLoginForm())

    expect(result.current.formData).toEqual({ email: 'user@example.com', password: '', rememberMe: true })
    expect(localStorage.getItem(STORAGE_KEY_LOGIN_EMAIL)).toBe('user@example.com')
  })
})

describe('useLoginSubmit', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  const credentials = { email: 'user@example.com', password: 'secret', rememberMe: false }

  it('mahalliy urinish faqat 401 javobda hisoblanadi', async () => {
    const { result, onAddAttempt, onSetRetryAfter } = renderSubmit()

    fetchWithCsrf.mockResolvedValueOnce(Response.json({ error: 'Server xatosi' }, { status: 500 }))
    await act(() => result.current.handleSubmit(submitEvent, credentials))
    expect(result.current.error).toBe('Server xatosi')
    expect(onAddAttempt).not.toHaveBeenCalled()
    expect(onSetRetryAfter).not.toHaveBeenCalled()

    fetchWithCsrf.mockResolvedValueOnce(Response.json({ error: "Email yoki parol noto'g'ri" }, { status: 401 }))
    await act(() => result.current.handleSubmit(submitEvent, credentials))
    expect(onAddAttempt).toHaveBeenCalledTimes(1)
  })

  it("bo'sh email uchun kiritish, xato email uchun format haqida aytadi", async () => {
    const { result } = renderSubmit()

    await act(() => result.current.handleSubmit(submitEvent, { ...credentials, email: '' }))
    expect(result.current.fieldErrors.email).toBe('Email kiritilishi shart')

    await act(() => result.current.handleSubmit(submitEvent, { ...credentials, email: 'xato' }))
    expect(result.current.fieldErrors.email).toBe("Email noto'g'ri kiritildi")
  })

  it('xabar yopilganda maydon xatolari ham tozalanadi', async () => {
    const { result } = renderSubmit()

    await act(() => result.current.handleSubmit(submitEvent, { ...credentials, email: 'xato' }))
    expect(result.current.fieldErrors.email).toBeTruthy()

    act(() => result.current.dismissError())
    expect(result.current.fieldErrors).toEqual({})
  })
})
