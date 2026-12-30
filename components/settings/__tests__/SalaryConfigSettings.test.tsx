import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { SWRConfig } from "swr"
import "@testing-library/jest-dom"

import { DashboardSalaryCard } from "@/components/dashboard/DashboardSalaryCard"
import SalaryConfigSettings from "@/components/settings/SalaryConfigSettings"

const fetchWithCsrf = vi.hoisted(() => vi.fn())
vi.mock("@/lib/client/fetch-with-csrf", () => ({ fetchWithCsrf }))
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirmDialog: () => ({ confirmAsync: async () => true }) }))

const respondWith = (body: unknown) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body))))
const renderFresh = (ui: React.ReactNode) =>
  render(<SWRConfig value={{ provider: () => new Map() }}>{ui}</SWRConfig>)

describe("salary configuration", () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it("saves the salary, hours and working days of one employee", async () => {
    respondWith({ members: [{ userId: "u-1", name: "Aziza", config: null }] })
    fetchWithCsrf.mockImplementation(async () => new Response("{}"))
    renderFresh(<SalaryConfigSettings />)

    const form = within(await screen.findByRole("form", { name: "Aziza oyligi" }))
    fireEvent.change(form.getByLabelText("Oylik maosh (so'm)"), { target: { value: "5000000" } })
    fireEvent.click(form.getByRole("checkbox", { name: "Sha" }))
    fireEvent.click(form.getByRole("button", { name: "Saqlash" }))

    await waitFor(() => expect(fetchWithCsrf).toHaveBeenCalledTimes(1))
    const [url, init] = fetchWithCsrf.mock.calls[0]
    expect(url).toBe("/api/salary/configs")
    expect(JSON.parse(init.body)).toEqual({
      userId: "u-1",
      baseMonthlyCents: 500_000_000,
      workStartTime: "09:00",
      workEndTime: "18:00",
      workDays: [1, 2, 3, 4, 5, 6],
    })
  })

  it("always shows the dashboard salary card and says when no salary is set", async () => {
    const snapshot = { currency: "UZS", baseMonthlyCents: 500_000_000, netCurrentCents: 120_000_000, todayAdjustments: [], recentAdjustments: [] }
    respondWith({ ...snapshot, baseMonthlyCents: 0, netCurrentCents: 0, configured: false })
    renderFresh(<DashboardSalaryCard userDisplayName="Aziza" />)
    expect(screen.getByText("Oylik maosh")).toBeInTheDocument()
    expect(await screen.findByText("Belgilanmagan")).toBeInTheDocument()
    cleanup()

    respondWith({ ...snapshot, configured: true })
    renderFresh(<DashboardSalaryCard userDisplayName="Aziza" />)
    expect(await screen.findByText(/1\D200\D000 so'm/)).toBeInTheDocument()
    expect(screen.queryByText("Belgilanmagan")).not.toBeInTheDocument()
  })
})
