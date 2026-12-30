import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import "@testing-library/jest-dom"
import { SWRConfig } from "swr"
import { toast } from "sonner"

import AnalyticsPage from "@/app/(dashboard)/analytics/page"
import { api } from "@/lib/client/api"

vi.mock("@/lib/client/hooks/use-workspace-settings", () => ({
  useWorkspaceSettings: () => ({ settings: { defaultCurrency: "USD" }, isEnabled: () => true }),
}))
vi.mock("@/components/ui/confirm-dialog", () => ({
  useConfirmDialog: () => ({ confirmAsync: vi.fn(async () => true) }),
}))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }))

const calls = { total: 0, incoming: 0, outgoing: 0, missed: 0, avgDurationSeconds: 0, totalDurationSeconds: 0 }
const spend = {
  id: "spend-1",
  utmSource: "Instagram",
  amountCents: 5_000,
  currency: "USD",
  periodStart: "2026-12-01T00:00:00.000Z",
  periodEnd: "2026-12-31T23:59:59.999Z",
}

describe("analytics page", () => {
  let permissions: Record<string, Record<string, boolean>>
  let roiFails: boolean
  const fetchMock = vi.fn(async (url: string) => {
    if (url === "/api/me/permissions") return Response.json({ permissions })
    if (url === "/api/analytics/roi") {
      return roiFails
        ? Response.json({ error: "Server xatosi" }, { status: 500 })
        : Response.json({ roiData: [], leadSourceData: [], leadSourceMode: "lead", currency: "USD" })
    }
    if (url === "/api/analytics/sales-velocity") return Response.json({ averageVelocityDays: 3, stageStats: [] })
    if (url === "/api/analytics/activity-heatmap") return Response.json([])
    if (url.startsWith("/api/analytics/calls")) return Response.json({ summary: calls, employees: [] })
    if (url.startsWith("/api/analytics/funnel")) return Response.json({ funnel: [], pipelines: [], totalDeals: 0 })
    if (url === "/api/marketing-spend") return Response.json({ spends: [spend] })
    return Response.json({ sources: [] })
  })
  const requestCount = (prefix: string) => fetchMock.mock.calls.filter(([url]) => url.startsWith(prefix)).length

  beforeEach(() => {
    permissions = { analytics: { view: true, export: true }, settings: { edit: true } }
    roiFails = false
    vi.stubGlobal("fetch", fetchMock)
    vi.stubGlobal("ResizeObserver", class {
      observe() {}
      unobserve() {}
      disconnect() {}
    })
    URL.createObjectURL = vi.fn(() => "blob:csv")
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {})
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    vi.clearAllMocks()
  })

  function renderPage() {
    render(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false }}>
        <AnalyticsPage />
      </SWRConfig>
    )
  }

  it("refetches the funnel and call cards together with the rest of the page", async () => {
    renderPage()
    const refresh = await screen.findByRole("button", { name: "Yangilash" })
    await waitFor(() => expect(requestCount("/api/analytics/calls")).toBe(1))
    await waitFor(() => expect(refresh).toBeEnabled())

    fireEvent.click(refresh)

    await waitFor(() => {
      expect(requestCount("/api/analytics/roi")).toBe(2)
      expect(requestCount("/api/analytics/funnel")).toBe(2)
      expect(requestCount("/api/analytics/calls")).toBe(2)
    })
    expect(requestCount("/api/me/permissions")).toBe(1)
  })

  it("hides export and marketing spend from roles without those permissions", async () => {
    permissions = { analytics: { view: true, export: false }, settings: { edit: false } }
    renderPage()
    await screen.findByRole("button", { name: "Yangilash" })
    await waitFor(() => expect(requestCount("/api/me/permissions")).toBe(1))

    expect(screen.queryByRole("button", { name: "Eksport" })).not.toBeInTheDocument()
    expect(screen.queryByText("Marketing xarajatlari")).not.toBeInTheDocument()
  })

  it("leaves a section that failed to load out of the file and says so", async () => {
    roiFails = true
    const parts: string[] = []
    vi.stubGlobal("Blob", class {
      constructor(content: string[]) {
        parts.push(...content)
      }
    })
    renderPage()

    fireEvent.click(await screen.findByRole("button", { name: "Eksport" }))

    expect(parts[0]).toBe("\uFEFF")
    expect(parts[1]).not.toContain("Jami daromad")
    expect(toast.warning).toHaveBeenCalledWith("Yuklanmagan bo'limlar faylga kirmadi: ROI va manbalar")
    expect(toast.success).not.toHaveBeenCalled()
  })

  it("saves and deletes marketing spend and recalculates ROI", async () => {
    const request = vi.spyOn(api, "request").mockResolvedValue({} as never)
    renderPage()
    fireEvent.change(await screen.findByLabelText("Manba"), { target: { value: "Telegram" } })
    fireEvent.change(screen.getByLabelText("Summa (USD)"), { target: { value: "19.99" } })
    fireEvent.change(screen.getByLabelText("Boshlanish sanasi"), { target: { value: "2026-12-01" } })
    fireEvent.change(screen.getByLabelText("Tugash sanasi"), { target: { value: "2026-12-31" } })
    fireEvent.click(screen.getByRole("button", { name: "Qo'shish" }))

    await waitFor(() => expect(requestCount("/api/analytics/roi")).toBe(2))
    expect(JSON.parse(String((request.mock.calls[0]?.[1] as RequestInit).body))).toEqual({
      utmSource: "Telegram",
      amountCents: 1999,
      periodStart: "2026-12-01T00:00:00.000Z",
      periodEnd: "2026-12-31T23:59:59.999Z",
    })

    fireEvent.click(await screen.findByRole("button", { name: "Instagram xarajatini o'chirish" }))
    await waitFor(() =>
      expect(request).toHaveBeenLastCalledWith("/api/marketing-spend?id=spend-1", { method: "DELETE" })
    )
  })
})
