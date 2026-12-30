import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { fetchWithCsrf, router } = vi.hoisted(() => ({
  fetchWithCsrf: vi.fn(),
  router: { replace: vi.fn(), refresh: vi.fn() },
}))

vi.mock('@/lib/client/fetch-with-csrf', () => ({ fetchWithCsrf }))
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams({ token: 'a'.repeat(64) }),
}))
vi.mock('@/components/onboarding/localization-options', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/onboarding/localization-options')>()),
  detectBrowserTimeZone: () => 'Asia/Tashkent',
}))

import ForgotPasswordPage from '../forgot-password/page'
import RegisterPage from '../register/page'
import ResetPasswordPage from '../reset-password/page'
import { SetupPasswordClient } from '../setup-password/SetupPasswordClient'

describe('auth sahifalari', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(cleanup)

  it("ro'yxatdan o'tishda soha, vaqt mintaqasi va valyuta ham yuboriladi", async () => {
    fetchWithCsrf.mockResolvedValue(Response.json({ error: 'xato' }, { status: 400 }))
    render(<RegisterPage />)

    fireEvent.change(screen.getByLabelText('Kompaniya nomi'), { target: { value: 'Alfa Savdo' } })
    fireEvent.click(screen.getByRole('radio', { name: /Savdo va e-commerce/ }))
    fireEvent.submit(screen.getByRole('button', { name: 'Hisob ochish' }).closest('form')!)

    expect(await screen.findByText('xato')).toBeInTheDocument()
    expect(JSON.parse(fetchWithCsrf.mock.calls[0][1].body)).toMatchObject({
      workspaceName: 'Alfa Savdo',
      industry: 'retail',
      timezone: 'Asia/Tashkent',
      defaultCurrency: 'UZS',
    })
    expect(router.replace).not.toHaveBeenCalled()
  })

  it("muvaffaqiyatli ro'yxatdan o'tgach bir marta dashboard'ga o'tadi", async () => {
    fetchWithCsrf.mockResolvedValue(Response.json({ user: { id: 'u1' } }))
    render(<RegisterPage />)

    fireEvent.submit(screen.getByRole('button', { name: 'Hisob ochish' }).closest('form')!)

    await waitFor(() => expect(screen.getByRole('button', { name: 'Hisob ochish' })).toBeEnabled())
    expect(router.replace.mock.calls).toEqual([['/dashboard']])
    expect(router.refresh).toHaveBeenCalledTimes(1)
    expect(fetchWithCsrf).toHaveBeenCalledTimes(1)
  })

  it("parolni tiklash so'rovi tarmoq xatosida jim qolmaydi", async () => {
    fetchWithCsrf.mockRejectedValue(new TypeError('Failed to fetch'))
    render(<ForgotPasswordPage />)

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'user@example.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Tiklash havolasini yuborish' }))

    expect(await screen.findByText(/Tarmoq xatosi yuz berdi/)).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Tiklash havolasini yuborish' })).toBeEnabled())
  })

  it("parol qoidasi register, reset va setup sahifalarida serverdagi bilan bir xil (12 ta belgi)", () => {
    render(<RegisterPage />)
    expect(screen.getByLabelText('Parol')).toHaveAccessibleDescription(/Kamida 12 ta belgi/)
    cleanup()

    render(<ResetPasswordPage />)
    expect(screen.getByText(/Kamida 12 ta belgi/)).toBeInTheDocument()
    cleanup()

    render(<SetupPasswordClient token="token" />)
    expect(screen.getByText(/Kamida 12 ta belgi/)).toBeInTheDocument()
  })

  it.each(['', 'token'])("taklif sahifasidan chiqish yo'li bor (token: '%s')", (token) => {
    render(<SetupPasswordClient token={token} />)

    expect(screen.getByRole('link', { name: 'Kirish' })).toHaveAttribute('href', '/login')
    expect(screen.getByRole('link', { name: 'Parolni tiklash' })).toHaveAttribute('href', '/forgot-password')
    expect(screen.getByText(/administratordan yangi taklif/)).toBeInTheDocument()
  })
})
