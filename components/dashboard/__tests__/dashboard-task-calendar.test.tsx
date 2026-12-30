import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { DashboardTaskCalendar } from '../widgets/DashboardTaskCalendar'

describe('DashboardTaskCalendar', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it("yuklanmagan oyni bo'sh oy sifatida ko'rsatmaydi va qayta urinish beradi", async () => {
    let response = () => Response.json({ error: 'Server xatosi' }, { status: 500 })
    vi.stubGlobal('fetch', vi.fn(async () => response()))
    render(
      <SWRConfig value={{ provider: () => new Map() }}>
        <DashboardTaskCalendar />
      </SWRConfig>
    )
    expect(screen.getByRole('status').textContent).toBe('Yuklanmoqda...')
    expect((await screen.findByRole('alert')).textContent).toContain("Vazifalarni yuklab bo'lmadi.")

    response = () => Response.json({ tasks: [] })
    fireEvent.click(screen.getByRole('button', { name: 'Qayta urinish' }))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(screen.queryByRole('status')).toBeNull()
  })

  it("vazifani workspace kuniga qo'yadi va tanlangan kunning vazifalarini ro'yxatda ko'rsatadi", async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const params = new URL(url, 'http://localhost').searchParams
        const year = Number(params.get('year'))
        const monthIndex = Number(params.get('month'))
        const month = `${year}-${String(monthIndex + 1).padStart(2, '0')}`
        return Response.json({
          year,
          monthIndex,
          truncated: true,
          tasks: [
            {
              id: 't-1',
              title: "Hujjat yig'ish",
              isDone: false,
              // Lahza ataylab boshqa kunga to'g'ri keladi: kun faqat dueAtLocal'dan olinishi kerak
              dueAt: `${month}-20T12:00:00.000Z`,
              dueAtLocal: `${month}-15 00:30`,
              createdAt: `${month}-01T00:00:00.000Z`,
            },
          ],
        })
      })
    )
    render(
      <SWRConfig value={{ provider: () => new Map() }}>
        <DashboardTaskCalendar />
      </SWRConfig>
    )

    const day = await screen.findByTitle(/^15-kun: 1 ta vazifa/)
    expect(screen.getByText(/Vazifalar juda ko'p/)).toBeTruthy()
    fireEvent.click(day)
    expect(screen.getByRole('link', { name: "00:30 - Hujjat yig'ish" }).getAttribute('href')).toBe('/tasks?id=t-1')

    fireEvent.click(screen.getByTitle('Oldingi oy'))
    expect(screen.queryByRole('link')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Bugun' }))
    expect(screen.getAllByRole('button', { pressed: true })).toHaveLength(1)
  })
})
