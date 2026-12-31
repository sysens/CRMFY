import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import "@testing-library/jest-dom"
import type { ReactNode } from "react"
import { SWRConfig } from "swr"

import { CallAnalytics } from "@/components/analytics/CallAnalytics"
import { RoiMetrics } from "@/components/analytics/RoiMetrics"
import { SalesFunnel } from "@/components/analytics/SalesFunnel"
import { formatAnalyticsMoney } from "@/components/analytics/analytics-client"

vi.mock("@/lib/client/hooks/use-workspace-settings", () => ({
  useWorkspaceSettings: vi.fn(() => ({ settings: { defaultCurrency: "UZS" }, isEnabled: () => true })),
}))

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })
}

function renderWithSWR(node: ReactNode) {
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false }}>
      {node}
    </SWRConfig>
  )
}

describe("analytics widgets", () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal("fetch", fetchMock)
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it("shows a per-widget error instead of crashing when the funnel API fails", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ error: "Server xatosi" }, 500))

    renderWithSWR(<SalesFunnel />)

    expect(await screen.findByText("Server xatosi")).toBeInTheDocument()
    expect(screen.getByText("Qayta urinish")).toBeInTheDocument()
  })

  it("shows a permission message when call analytics returns 403", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ error: "Ruxsat yo'q" }, 403))

    renderWithSWR(<CallAnalytics />)

    expect(await screen.findByText("Qo'ng'iroqlar statistikasini ko'rish huquqi yo'q.")).toBeInTheDocument()
    expect(screen.queryByText("Qayta urinish")).not.toBeInTheDocument()
  })

  it("shows call durations in clear units and lets the viewer open every employee", async () => {
    const counts = { total: 7, incoming: 3, outgoing: 3, missed: 1 }
    const employees = Array.from({ length: 7 }, (_, index) => ({
      userId: `u-${index}`,
      userName: `Xodim ${index}`,
      ...counts,
      avgDurationSeconds: 0,
    }))
    fetchMock.mockResolvedValue(
      jsonResponse({ summary: { ...counts, avgDurationSeconds: 3900, totalDurationSeconds: 3900 }, employees }, 200)
    )

    renderWithSWR(<CallAnalytics />)

    expect(await screen.findByText(/1 soat 5 daq/)).toBeInTheDocument()
    expect(screen.getByText("Butun davr uchun")).toBeInTheDocument()
    expect(screen.queryByText("Xodim 6")).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Yana 2 ta xodim" }))
    expect(screen.getByText("Xodim 6")).toBeInTheDocument()
  })

  it("formats funnel values in the response currency and shows the other-currency note", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        {
          funnel: [
            {
              stageId: "s1",
              stageName: "Yangi",
              color: "#111111",
              count: 2,
              won: 0,
              lost: 0,
              active: 2,
              percentage: 100,
              value: 1500,
            },
          ],
          pipeline: { id: "p1", name: "Asosiy" },
          pipelines: [{ id: "p1", name: "Asosiy" }],
          totalDeals: 2,
          currency: "EUR",
          otherCurrencyDealCount: 1,
        },
        200
      )
    )

    renderWithSWR(<SalesFunnel />)

    expect(await screen.findByText(formatAnalyticsMoney(1500, "EUR", { compact: true }))).toBeInTheDocument()
    expect(screen.getByText("Boshqa valyutadagi bitimlar summaga qo'shilmagan (1 ta)")).toBeInTheDocument()
    expect(screen.getByText("So'nggi 30 kunda yaratilgan bitimlar")).toBeInTheDocument()
    expect(screen.getByText("jamidan 100%")).toBeInTheDocument()
  })

  it("keeps the pipeline selector when the chosen pipeline is gone and only one is left", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ funnel: [], pipeline: null, pipelines: [{ id: "p1", name: "Asosiy" }], totalDeals: 0 }, 200)
    )

    renderWithSWR(<SalesFunnel />)

    expect(await screen.findByText("Voronka ma'lumotlari mavjud emas")).toBeInTheDocument()
    expect(screen.getByRole("combobox", { name: "Voronka" })).toBeInTheDocument()
  })

  it("does not present ROAS and CAC as results when no spend was entered", () => {
    render(
      <RoiMetrics
        currency="USD"
        onRetry={vi.fn()}
        metrics={{
          totalRevenue: 200,
          totalSpend: 0,
          totalProfit: 200,
          overallRoi: 0,
          roas: 0,
          cac: 0,
          ltv: 200,
          newCustomers: 1,
          totalLeads: 4,
          conversionRate: 25,
        }}
      />
    )

    expect(screen.getAllByText("Hisoblanmadi")).toHaveLength(2)
    expect(screen.queryByText("0.00x")).not.toBeInTheDocument()
  })

  it("hides spend-based ROI metrics when spend is not visible", () => {
    render(
      <RoiMetrics
        currency="USD"
        onRetry={vi.fn()}
        spendVisible={false}
        metrics={{
          totalRevenue: 200,
          totalSpend: 0,
          totalProfit: 200,
          overallRoi: 0,
          roas: 0,
          cac: 0,
          ltv: 200,
          newCustomers: 1,
          totalLeads: 4,
          conversionRate: 25,
        }}
      />
    )

    expect(screen.getAllByText("—")).toHaveLength(4)
    expect(screen.getByText("25%")).toBeInTheDocument()
  })
  it("shows a dash for conversion and LTV when there is nothing to calculate from", () => {
    render(
      <RoiMetrics
        currency="USD"
        onRetry={vi.fn()}
        metrics={{
          totalRevenue: 0,
          totalSpend: 100,
          totalProfit: -100,
          overallRoi: -100,
          roas: 0,
          cac: 0,
          ltv: 0,
          newCustomers: 0,
          totalLeads: 0,
          conversionRate: 0,
        }}
      />
    )

    expect(screen.getAllByText("—")).toHaveLength(2)
    expect(screen.queryByText("0%")).not.toBeInTheDocument()
  })
})
