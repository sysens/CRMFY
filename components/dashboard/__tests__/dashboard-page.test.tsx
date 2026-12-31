import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom"

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  query: "",
  warning: vi.fn(),
  request: vi.fn(),
  calendarFetch: vi.fn(async () => ({})),
  realtimeUpdate: () => {},
  dragEnd: null as null | ((event: unknown) => void),
  data: {} as Record<string, unknown>,
}))

vi.mock("next/navigation", () => {
  const router = { push: mocks.push }
  return {
    useRouter: () => router,
    usePathname: () => "/dashboard",
    useSearchParams: () => new URLSearchParams(mocks.query),
  }
})
vi.mock("sileo", () => ({ sileo: { warning: mocks.warning, error: vi.fn(), success: vi.fn() } }))
vi.mock("@/lib/client/api", () => ({ ApiError: class extends Error {}, api: { request: mocks.request } }))
vi.mock("@dnd-kit/core", async (original) => ({
  ...(await original<typeof import("@dnd-kit/core")>()),
  DndContext: ({ children, onDragEnd }: { children: React.ReactNode; onDragEnd: (event: unknown) => void }) => {
    mocks.dragEnd = onDragEnd
    return <>{children}</>
  },
}))
vi.mock("@/components/dashboard/hooks/useDashboardData", () => ({ useDashboardData: () => mocks.data }))
vi.mock("@/components/dashboard/hooks/useDashboardRealtime", () => ({
  useDashboardRealtime: (_workspaceId: string, onUpdate: () => void) => {
    mocks.realtimeUpdate = onUpdate
  },
}))
vi.mock("@/components/dashboard/DashboardBackgroundGalleryModal", () => ({ DashboardBackgroundGalleryModal: () => null }))
vi.mock("@/components/DashboardPersonalization", () => ({ DashboardPersonalization: () => null }))
vi.mock("@/components/dashboard/DashboardFilters", () => ({ DashboardFilters: () => null }))
vi.mock("@/components/dashboard/WidgetRegistry", () => ({
  WIDGET_SPANS: {},
  renderWidget: (id: string, props: { navigateToDeals?: (filters: Record<string, string>) => void }) => {
    if (id === "task_calendar") return <CalendarProbe />
    const open = props.navigateToDeals
    return id === "row1_stats" && open ? (
      <button onClick={() => open({ showClosed: "true", status: "won", dateField: "closedAt" })}>Yutilgan</button>
    ) : null
  },
}))

function CalendarProbe() {
  useSWR("/api/dashboard/task-calendar?year=2026&month=11", mocks.calendarFetch)
  return null
}

import useSWR, { SWRConfig } from "swr"
import DashboardPage from "@/components/DashboardPage"
import { DEFAULT_CONFIG } from "@/components/dashboard/types"

const pipelines = [
  { id: "p-1", name: "Sotuv" },
  { id: "p-2", name: "Hamkorlar" },
]
const savedLayouts = () =>
  mocks.request.mock.calls
    .filter(([, init]) => init?.method === "POST")
    .map(([, init]) => (JSON.parse(init.body) as { layout: { id: string }[] }).layout.map((item) => item.id))

beforeEach(() => {
  vi.clearAllMocks()
  mocks.query = ""
  mocks.request.mockImplementation(async () => ({}))
  mocks.data = {
    stats: {
      allPipelines: pipelines,
      allBranches: [{ id: "b-1", name: "Chilonzor" }],
      pipelines: pipelines.map(({ id, name }) => ({ pipelineId: id, pipelineName: name, dealCount: 0, stages: [] })),
    },
    error: null,
    validationError: null,
    hasStaleData: false,
    isLoading: false,
    refresh: vi.fn(),
  }
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe("DashboardPage", () => {
  it("asks for the pipeline when the card covers several of them", async () => {
    render(<DashboardPage />)
    fireEvent.click(screen.getByRole("button", { name: "Yutilgan" }))
    expect(mocks.push).not.toHaveBeenCalled()

    fireEvent.click(await screen.findByRole("button", { name: "Hamkorlar" }))
    expect(mocks.push.mock.calls[0][0]).toContain("/deals?pipelineId=p-2")
    expect(mocks.push.mock.calls[0][0]).toContain("status=won")
  })

  it("resets a deleted pipeline and branch in one URL change", () => {
    mocks.query = "pipelineId=gone&branchId=gone&period=thisMonth"
    window.history.replaceState(null, "", `/dashboard?${mocks.query}`)
    const replaceState = vi.spyOn(window.history, "replaceState")
    render(<DashboardPage />)

    expect(replaceState).toHaveBeenCalledTimes(1)
    expect(replaceState).toHaveBeenCalledWith(null, "", "/dashboard?period=thisMonth")
    replaceState.mockRestore()
    window.history.replaceState(null, "", "/")
  })

  it("warns about the custom period only after both dates are chosen", () => {
    mocks.query = "period=custom&startDate=2026-10-05"
    mocks.data = { ...mocks.data, validationError: "Sanalarni to'liq kiriting." }
    const { rerender } = render(<DashboardPage />)
    expect(mocks.warning).not.toHaveBeenCalled()

    mocks.query = "period=custom&startDate=2026-10-05&endDate=2026-10-01"
    mocks.data = { ...mocks.data, validationError: "Boshlanish sanasi tugash sanasidan oldin bo'lishi kerak." }
    rerender(<DashboardPage />)
    expect(mocks.warning).toHaveBeenCalledTimes(1)
  })

  it("saves a pending widget order when the page is left right after a drag", async () => {
    const { unmount } = render(<DashboardPage />)
    await act(async () => {})
    act(() => mocks.dragEnd?.({ active: { id: "row1_stats" }, over: { id: "target_vs_actual" } }))
    expect(savedLayouts()).toHaveLength(0)

    unmount()
    expect(savedLayouts()[0].slice(0, 2)).toEqual(["target_vs_actual", "row1_stats"])
  })

  it("keeps a newer order when an older save answers late", async () => {
    vi.useFakeTimers()
    render(<DashboardPage />)
    await act(async () => {})
    let finishFirstSave: (value: unknown) => void = () => {}
    mocks.request.mockImplementationOnce(() => new Promise((resolve) => (finishFirstSave = resolve)))

    act(() => mocks.dragEnd?.({ active: { id: "row1_stats" }, over: { id: "target_vs_actual" } }))
    await act(async () => void vi.advanceTimersByTime(400))
    act(() => mocks.dragEnd?.({ active: { id: "row1_stats" }, over: { id: "sales_activity" } }))
    await act(async () => finishFirstSave({ success: true }))
    await act(async () => void vi.advanceTimersByTime(400))

    // Uchinchi surish ekrandagi tartibdan boshlanadi — kechikkan javob uni qaytarib yubormagan
    act(() => mocks.dragEnd?.({ active: { id: "target_vs_actual" }, over: { id: "sales_activity" } }))
    await act(async () => void vi.advanceTimersByTime(400))
    expect(savedLayouts().at(-1)?.slice(0, 3)).toEqual(["sales_activity", "target_vs_actual", "row1_stats"])
  })

  it("refreshes the separately loaded widgets on a realtime event", async () => {
    // Alohida kesh: oldingi testlarning so'rovi takror deb hisoblanmasin
    render(
      <SWRConfig value={{ provider: () => new Map() }}>
        <DashboardPage />
      </SWRConfig>
    )
    await waitFor(() => expect(mocks.calendarFetch).toHaveBeenCalledTimes(1))

    await act(async () => mocks.realtimeUpdate())
    await waitFor(() => expect(mocks.calendarFetch).toHaveBeenCalledTimes(2))
  })

  it("offers no way to the deals section without access to it", () => {
    render(<DashboardPage canOpenDeals={false} />)
    expect(screen.queryByRole("button", { name: "Yutilgan" })).not.toBeInTheDocument()
  })

  it("explains an empty page when every widget is hidden", async () => {
    const layout = DEFAULT_CONFIG.map((widget) => ({ ...widget, visible: false }))
    mocks.request.mockImplementation(async (url: string) => (url === "/api/me" ? {} : { layout }))
    render(<DashboardPage />)
    expect(await screen.findByText(/Barcha vidjetlar yashirilgan/)).toBeInTheDocument()
  })

  it("gives every widget a focusable move button", () => {
    render(<DashboardPage />)
    expect(screen.getByRole("button", { name: "Asosiy statistika: o'rnini almashtirish" })).toHaveAttribute("tabindex", "0")
  })
})
