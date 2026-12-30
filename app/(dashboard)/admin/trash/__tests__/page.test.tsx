import React from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { request, toast } = vi.hoisted(() => ({
  request: vi.fn(),
  toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() },
}))

vi.mock('@/lib/client/api', () => ({ api: { request } }))
vi.mock('sonner', () => ({ toast }))

import TrashPage from '../page'

const response = (names: string[]) => ({
  ok: true,
  json: async () => ({
    items: names.map((name) => ({ id: name, type: 'contact', displayName: name, deletedAt: '2026-01-01T00:00:00.000Z' })),
    total: names.length,
    page: 1,
    limit: 20,
    totalPages: 1,
  }),
})

describe('TrashPage', () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('ignores a slow response of an older search', async () => {
    let resolveFirst: (value: unknown) => void = () => undefined
    fetchMock
      .mockReturnValueOnce(new Promise((resolve) => { resolveFirst = resolve }))
      .mockResolvedValue(response(['Yangi natija']))

    render(<TrashPage />)
    fireEvent.change(screen.getByPlaceholderText("O'chirilgan elementlarni qidirish..."), { target: { value: 'yangi' } })
    await screen.findByText('Yangi natija')

    await act(async () => { resolveFirst(response(['Eski natija'])) })

    expect(screen.queryByText('Eski natija')).toBeNull()
    expect(screen.getByText('Yangi natija')).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('says that the list of all types is cut off', async () => {
    const full = response(['Ali'])
    fetchMock.mockResolvedValue({ ...full, json: async () => ({ ...(await full.json()), truncated: true }) })

    render(<TrashPage />)

    expect(await screen.findByText(/faqat oxirgi 2000 ta element/)).toBeTruthy()
  })

  it('shows no count next to a loading error', async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ error: "Yuklab bo'lmadi" }) })

    render(<TrashPage />)

    expect(await screen.findByText("Yuklab bo'lmadi")).toBeTruthy()
    expect(screen.queryByText('0 ta')).toBeNull()
  })

  it('hides the old error while a retry is loading and asks the server once', async () => {
    let resolveRetry: (value: unknown) => void = () => undefined
    fetchMock
      .mockResolvedValueOnce({ ok: false, json: async () => ({ error: "Yuklab bo'lmadi" }) })
      .mockReturnValueOnce(new Promise((resolve) => { resolveRetry = resolve }))

    render(<TrashPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Qayta urinish' }))

    expect(screen.queryByText("Yuklab bo'lmadi")).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Yangilash' }).disabled).toBe(true)

    await act(async () => { resolveRetry(response(['Ali'])) })
    expect(screen.getByText('Ali')).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('warns that the files are deleted too and the call recordings are kept', async () => {
    fetchMock.mockResolvedValue(response(['Ali']))

    render(<TrashPage />)
    await screen.findByText('Ali')
    fireEvent.click(screen.getByRole('button', { name: "O'chirish" }))

    expect(await screen.findByText(/yuklangan fayllar ham o'chadi, qo'ng'iroq yozuvlari saqlanadi/)).toBeTruthy()
  })

  it('says that nothing was restored when the item is already gone', async () => {
    fetchMock.mockResolvedValue(response(['Ali']))
    request.mockResolvedValue({ success: true, count: 0 })

    render(<TrashPage />)
    await screen.findByText('Ali')
    fireEvent.click(screen.getByRole('button', { name: 'Tiklash' }))
    const buttons = await screen.findAllByRole('button', { name: 'Tiklash' })
    fireEvent.click(buttons[buttons.length - 1])

    await waitFor(() => expect(toast.warning).toHaveBeenCalled())
    expect(toast.success).not.toHaveBeenCalled()
  })
})
