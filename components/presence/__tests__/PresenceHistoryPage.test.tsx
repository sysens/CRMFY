import { afterEach, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"

import { PresenceHistoryPage } from "@/components/presence/PresenceHistoryPage"

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it.each([
  [false, /faqat o'zingizning ish vaqtingiz/],
  [true, /^Xodimlarning ishga kelishi/],
])("says whose hours are listed (canViewAll: %s)", async (canViewAll, text) => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ dailyStats: [], canViewAll })))
  render(<PresenceHistoryPage />)

  await screen.findByText("Hozircha ish vaqti yozuvlari yo'q.")
  expect(screen.getByText(text)).toBeTruthy()
})

it("shows only the error when loading fails, not zero totals or an empty list", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Yuklab bo'lmadi" }, { status: 500 })))
  render(<PresenceHistoryPage />)

  expect((await screen.findByRole("alert")).textContent).toBe("Yuklab bo'lmadi")
  expect(screen.queryByText("0 daq")).toBeNull()
  expect(screen.queryByText("Hozircha ish vaqti yozuvlari yo'q.")).toBeNull()
  expect(screen.getByRole("button", { name: "Yangilash" })).toHaveProperty("disabled", false)
})

it("does not bring back the old error when the day is switched away and back", async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ error: "Yuklab bo'lmadi" }, { status: 500 }))
    .mockReturnValue(new Promise(() => undefined))
  vi.stubGlobal("fetch", fetchMock)
  render(<PresenceHistoryPage />)
  await screen.findByText("Yuklab bo'lmadi")

  fireEvent.change(screen.getByLabelText("Kun"), { target: { value: "2026-04-21" } })
  fireEvent.change(screen.getByLabelText("Kun"), { target: { value: "" } })

  expect(screen.queryByText("Yuklab bo'lmadi")).toBeNull()
  expect(fetchMock).toHaveBeenCalledTimes(3)
})

it("shows the last action in words and loads the chosen day", async () => {
  const stat = {
    userId: "u-1",
    user: { id: "u-1", name: "Ali", email: "ali@example.com" },
    status: "OFFLINE",
    clockInCount: 1,
    firstClockIn: null,
    onlineMinutes: 0,
    awayMinutes: 0,
    offlineMinutes: 0,
    statusTransitions: 0,
  }
  const fetchMock = vi.fn(async (url: string) =>
    Response.json({
      canViewAll: true,
      dailyStats: [{ ...stat, lastAction: url.includes("from=") ? "CLOCK_OUT" : "GO_AWAY" }],
    })
  )
  vi.stubGlobal("fetch", fetchMock)
  render(<PresenceHistoryPage />)
  await screen.findByRole("cell", { name: "Pauza" })

  fireEvent.change(screen.getByLabelText("Kun"), { target: { value: "2026-04-21" } })

  await screen.findByText("Ishdan ketish")
  expect(fetchMock.mock.lastCall?.[0]).toBe("/api/presence/history?limit=100&from=2026-04-21&to=2026-04-21")
  expect(screen.getByText(/^21\.04\.2026 kuni/)).toBeTruthy()
})
