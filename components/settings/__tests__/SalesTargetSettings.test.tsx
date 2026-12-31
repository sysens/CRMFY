import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { SWRConfig } from "swr"
import "@testing-library/jest-dom"

import SalesTargetSettings, { fitToPeriod } from "@/components/settings/SalesTargetSettings"

const fetchWithCsrf = vi.hoisted(() => vi.fn())
vi.mock("@/lib/client/fetch-with-csrf", () => ({ fetchWithCsrf }))
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirmDialog: () => ({ confirmAsync: async () => true }) }))
vi.mock("@/components/dashboard/dashboard-currency", () => ({
  useDashboardCurrency: () => "UZS",
  formatMoneyFromCents: (cents: number) => String(cents / 100),
}))

const target = {
  id: "t-1",
  userId: null,
  period: "monthly",
  targetCents: 500_000,
  targetAmount: 5000,
  startDate: "2026-06-01",
  endDate: "2026-06-30",
}

describe("SalesTargetSettings", () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it("fits months, quarters and years to full calendar periods", () => {
    expect(fitToPeriod("monthly", "2028-02-15", "")).toEqual({ startDate: "2028-02-01", endDate: "2028-02-29" })
    expect(fitToPeriod("quarterly", "2026-11-05", "")).toEqual({ startDate: "2026-10-01", endDate: "2026-12-31" })
    expect(fitToPeriod("yearly", "2026-11-05", "")).toEqual({ startDate: "2026-01-01", endDate: "2026-12-31" })
    expect(fitToPeriod("custom", "2026-11-05", "2026-11-09")).toEqual({ startDate: "2026-11-05", endDate: "2026-11-09" })
    // Yil hali to'liq terilmagan
    expect(fitToPeriod("quarterly", "0020-11-05", "2026-12-31")).toEqual({ startDate: "0020-11-05", endDate: "2026-12-31" })
  })

  it("keeps the comma of the amount and refuses text that is not a number", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ targets: [], members: [] }))))
    fetchWithCsrf.mockImplementation(async () => new Response("{}"))
    render(
      <SWRConfig value={{ provider: () => new Map() }}>
        <SalesTargetSettings />
      </SWRConfig>
    )

    for (const value of ["1500,505", "0", "10000000001", "1500,50"]) {
      fireEvent.change(screen.getByLabelText("Reja summasi (UZS)"), { target: { value } })
      fireEvent.click(screen.getByRole("button", { name: "Saqlash" }))
    }

    await waitFor(() => expect(fetchWithCsrf).toHaveBeenCalledTimes(1))
    expect(JSON.parse(fetchWithCsrf.mock.calls[0][1].body).targetAmount).toBe(1500.5)
    fetchWithCsrf.mockClear()
  })

  it("edits an existing target and deletes it", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ targets: [target], members: [] }))))
    fetchWithCsrf.mockImplementation(async () => new Response("{}"))
    render(
      <SWRConfig value={{ provider: () => new Map() }}>
        <SalesTargetSettings />
      </SWRConfig>
    )

    fireEvent.click(await screen.findByRole("button", { name: "Butun kompaniya rejasini tahrirlash" }))
    fireEvent.change(screen.getByLabelText("Reja summasi (UZS)"), { target: { value: "7500" } })
    fireEvent.click(screen.getByRole("button", { name: "Saqlash" }))

    await waitFor(() => expect(fetchWithCsrf).toHaveBeenCalledTimes(1))
    expect(JSON.parse(fetchWithCsrf.mock.calls[0][1].body)).toEqual({
      id: "t-1",
      userId: null,
      period: "monthly",
      startDate: "2026-06-01",
      endDate: "2026-06-30",
      targetAmount: 7500,
    })

    fireEvent.click(screen.getByRole("button", { name: "Butun kompaniya rejasini o'chirish" }))
    await waitFor(() =>
      expect(fetchWithCsrf).toHaveBeenLastCalledWith("/api/settings/sales-target?id=t-1", { method: "DELETE" })
    )
  })
})
