import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { SWRConfig } from "swr"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom"

vi.mock("@/lib/client/hooks/use-workspace-settings", () => ({ useWorkspaceSettings: () => ({ settings: null }) }))

import { DashboardSalaryCard } from "../DashboardSalaryCard"
import { DashboardSalesTargetCard } from "../DashboardSalesTargetCard"
import { ConversionFunnelWidget } from "../widgets/ConversionFunnelWidget"
import { DashboardEmployeePresenceHeatmap } from "../widgets/EmployeePresenceHeatmapWidget"
import { ManagerPerformanceWidget } from "../widgets/ManagerPerformanceWidget"

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const manager = (id: string, dealCount: number, totalValueCents: number) => ({ id, name: `Menejer ${id}`, dealCount, totalValueCents })
const barWidth = (name: string) =>
  screen.getByText(name).closest("button")!.querySelector<HTMLElement>("[style*='width']")!.style.width

describe("ConversionFunnelWidget", () => {
  it("opens the clicked stage", async () => {
    // jsdom'da o'lchamlar 0 va animatsiya yurmaydi — grafik chizilmaydi
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 400, 300))
    vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(400)
    vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(300)
    vi.spyOn(window, "matchMedia").mockReturnValue({
      matches: true,
      addEventListener: () => {},
      removeEventListener: () => {},
    } as unknown as MediaQueryList)
    const onClickStage = vi.fn()
    const { container } = render(
      <ConversionFunnelWidget
        data={[
          { stageId: "s-1", stageName: "Yangi", count: 10, stageColor: "#111" },
          { stageId: "s-2", stageName: "Muzokara", count: 4, stageColor: "#222" },
        ]}
        onClickStage={onClickStage}
      />
    )

    const bar = container.querySelectorAll(".recharts-bar-rectangle")[1]?.querySelector("rect.cursor-pointer")
    expect(bar).toBeTruthy()
    fireEvent.click(bar!)
    expect(onClickStage).toHaveBeenCalledWith("s-2")

    fireEvent.mouseMove(container.querySelector(".recharts-wrapper")!, { clientX: 300, clientY: 100 })
    expect(await screen.findByText("4 ta bitim")).toBeInTheDocument()
    // Bosqichda hozir turgan bitimlar soni konversiya emas
    expect(screen.queryByText(/%/)).not.toBeInTheDocument()
  })

  it("names no busiest stage while there are no deals", () => {
    render(<ConversionFunnelWidget data={[{ stageId: "s-1", stageName: "Yangi", count: 0, stageColor: "#111" }]} />)
    expect(screen.getByTitle("-")).toHaveTextContent("-")
  })
})

describe("widgets that load their own data", () => {
  const salary = {
    configured: true,
    currency: "UZS",
    baseMonthlyCents: 500_000_00,
    accruedDailyCents: 100_000_00,
    totalPenaltiesCents: 0,
    totalCommissionsCents: 0,
    totalBonusesCents: 77_000_00,
    netCurrentCents: 177_000_00,
    todayAdjustments: [],
    recentAdjustments: [],
    workStartTime: "09:00",
    workEndTime: "18:00",
  }

  it.each([
    ["salary card", <DashboardSalaryCard key="s" userDisplayName="Ali" />, "Oylik ma'lumotini yuklab bo'lmadi.", salary, "Oylik maosh tafsilotlarini ochish"],
    ["heatmap", <DashboardEmployeePresenceHeatmap key="h" />, "Ish vaqtini yuklab bo'lmadi.", { year: 2026, employees: [] }, null],
  ])("%s shows a failed request as an error with a retry", async (_name, widget, message, payload, openLabel) => {
    let response = () => Response.json({}, { status: 500 })
    vi.stubGlobal("fetch", vi.fn(async () => response()))
    render(<SWRConfig value={{ provider: () => new Map() }}>{widget}</SWRConfig>)
    expect(await screen.findByRole("alert")).toHaveTextContent(message)
    expect(screen.queryByText(/topilmadi/)).not.toBeInTheDocument()

    response = () => Response.json(payload)
    fireEvent.click(screen.getByRole("button", { name: "Qayta urinish" }))
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument())

    if (openLabel) {
      fireEvent.click(await screen.findByRole("button", { name: openLabel }))
      expect((await screen.findByText("Bonuslar")).parentElement).toHaveTextContent(/77\D000/)
    }
  })

  it("heatmap says that a refresh failed and recovers by itself", async () => {
    vi.useFakeTimers()
    try {
      const payload = { year: 2026, employees: [] }
      let response = () => Response.json(payload)
      vi.stubGlobal("fetch", vi.fn(async () => response()))
      render(
        <SWRConfig value={{ provider: () => new Map() }}>
          <DashboardEmployeePresenceHeatmap />
        </SWRConfig>
      )
      await act(() => vi.advanceTimersByTimeAsync(100))
      expect(screen.queryByRole("alert")).not.toBeInTheDocument()

      response = () => Response.json({}, { status: 500 })
      await act(() => vi.advanceTimersByTimeAsync(61_000))
      expect(screen.getByRole("alert")).toHaveTextContent("Ish vaqtini yuklab bo'lmadi.")
      expect(screen.getByText(/topilmadi/)).toBeInTheDocument()

      response = () => Response.json(payload)
      await act(() => vi.advanceTimersByTimeAsync(60_000))
      expect(screen.queryByRole("alert")).not.toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe("ManagerPerformanceWidget", () => {
  it("measures every bar by value and lists all managers", () => {
    render(
      <ManagerPerformanceWidget
        currency="UZS"
        managers={[
          manager("a", 1, 1000),
          manager("b", 2, 500),
          manager("c", 50, 0),
          ...["d", "e", "f", "g"].map((id) => manager(id, 0, 0)),
        ]}
        onClickManager={vi.fn()}
      />
    )

    expect(barWidth("Menejer a")).toBe("100%")
    expect(barWidth("Menejer b")).toBe("50%")
    expect(barWidth("Menejer c")).toBe("0%")
    expect(screen.getByText("Menejer g")).toBeInTheDocument()
  })

  it("falls back to the deal count only when nobody has a value", () => {
    render(<ManagerPerformanceWidget managers={[manager("a", 4, 0), manager("b", 1, 0)]} onClickManager={vi.fn()} />)

    expect(barWidth("Menejer a")).toBe("100%")
    expect(barWidth("Menejer b")).toBe("25%")
  })

  it("shows the deals without an owner, but does not open an unfiltered board for them", () => {
    const onClickManager = vi.fn()
    render(
      <ManagerPerformanceWidget
        managers={[manager("a", 4, 100), { ...manager("", 2, 50), name: "Mas'ulsiz" }]}
        onClickManager={onClickManager}
      />
    )

    fireEvent.click(screen.getByText("Mas'ulsiz"))
    expect(onClickManager).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText("Menejer a"))
    expect(onClickManager).toHaveBeenCalledWith("a")
  })
})

describe("DashboardSalesTargetCard", () => {
  it("shows the days of the plan and says when the filter narrows only the sales", () => {
    const stats = {
      targetCents: 100_000,
      actualCents: 50_000,
      fulfillment: 50,
      period: "monthly",
      startDate: "2026-10-01",
      endDate: "2026-10-31",
      chartData: [],
    }
    const note = /Reja barcha filial va voronkalar uchun/
    const { rerender } = render(<DashboardSalesTargetCard stats={stats} currency="UZS" />)

    expect(screen.getByText("Oylik / 1 Okt – 31 Okt")).toBeInTheDocument()
    expect(screen.queryByText(note)).not.toBeInTheDocument()

    rerender(<DashboardSalesTargetCard stats={stats} currency="UZS" filtered />)
    expect(screen.getByText(note)).toBeInTheDocument()
  })
})
