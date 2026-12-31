import type { ReactNode } from "react"
import { act, renderHook, waitFor } from "@testing-library/react"
import type { DragEndEvent, DragOverEvent, DragStartEvent } from "@dnd-kit/core"
import { SWRConfig } from "swr"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  fetchWithCsrf: vi.fn(),
  toastInfo: vi.fn(),
  toastError: vi.fn(),
  usePusher: vi.fn(),
  replace: vi.fn(),
  params: new URLSearchParams(),
}))

vi.mock("next/navigation", () => {
  const router = { replace: mocks.replace, push: vi.fn() }
  return { useRouter: () => router, usePathname: () => "/deals", useSearchParams: () => mocks.params }
})
vi.mock("@/lib/client/api", () => ({
  api: { request: mocks.request },
  getAccessErrorMessage: (_error: unknown, fallback: string) => fallback,
}))
vi.mock("@/lib/client/fetch-with-csrf", () => ({ fetchWithCsrf: mocks.fetchWithCsrf }))
vi.mock("sonner", () => ({ toast: { error: mocks.toastError, info: mocks.toastInfo } }))

vi.mock("@/lib/client/use-pusher", () => ({ usePusher: mocks.usePusher }))

import { workflowColumnSortableId } from "@/components/kanban/SortableWorkflowKanbanColumn"
import { useBoardFilters } from "../hooks/useBoardFilters"
import { useBulkActions } from "../hooks/useBulkActions"
import { useDealDragDrop } from "../hooks/useDealDragDrop"
import { useDealsKanban } from "../hooks/useDealsKanban"
import { useDealsRealtime } from "../hooks/useDealsRealtime"
import type { DealColumn } from "../types"

const wrapper = ({ children }: { children: ReactNode }) => (
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{children}</SWRConfig>
)

function useBoard() {
  const kanban = useDealsKanban()
  const dragDrop = useDealDragDrop(
    kanban.columns,
    kanban.setColumns,
    kanban.dealsById,
    kanban.fetchBoard,
    kanban.searchQuery.trim().length > 0
  )
  return { kanban, dragDrop }
}

/** Server holati: bosqich -> bitim ID lari */
let stages: Record<string, string[]>
let boardUrls: string[]

function boardResponse(url: string) {
  const search = new URL(url, "http://localhost").searchParams.get("search")
  return {
    columns: Object.entries(stages).map(([id, dealIds]) => {
      const deals = dealIds.filter((dealId) => !search || dealId === search)
      return {
        id,
        name: id,
        color: "#fff",
        stageType: "normal",
        totalDeals: deals.length,
        deals: deals.map((dealId) => ({
          id: dealId,
          title: `Bitim ${dealId}`,
          valueCents: 0,
          currency: "UZS",
          createdAt: "2026-01-01T00:00:00.000Z",
        })),
      }
    }),
  }
}

const rect = { top: 0, height: 0 }
const dragEvent = (activeId: string, overId?: string) =>
  ({
    active: { id: activeId, rect: { current: { translated: null } } },
    over: overId ? { id: overId, rect } : null,
  }) as unknown as DragStartEvent & DragOverEvent & DragEndEvent

const dealIds = (board: ReturnType<typeof useBoard>, columnId: string) =>
  board.kanban.columns.find((column) => column.id === columnId)?.deals.map((deal) => deal.id)

const requestsTo = (part: string) =>
  mocks.fetchWithCsrf.mock.calls.filter(([url]) => String(url).includes(part)).map(([url]) => String(url))

async function renderBoard() {
  const view = renderHook(() => useBoard(), { wrapper })
  await waitFor(() => expect(view.result.current.kanban.columns).toHaveLength(2))
  return view
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.params = new URLSearchParams()
  stages = { new: ["a", "b", "c"], work: [] }
  boardUrls = []
  mocks.request.mockImplementation(async (url: string) => {
    if (url.startsWith("/api/pipelines")) return { pipelines: [{ id: "p1", name: "Sotuv", stages: [] }] }
    boardUrls.push(url)
    return boardResponse(url)
  })
  mocks.fetchWithCsrf.mockImplementation(async (url: string, init: { body: string }) => {
    const dealId = url.split("/")[3]
    if (url.endsWith("/move-stage")) {
      const { stageId } = JSON.parse(init.body) as { stageId: string }
      for (const id of Object.keys(stages)) stages[id] = stages[id].filter((item) => item !== dealId)
      stages[stageId].push(dealId)
    }
    return new Response("{}")
  })
})

describe("deals board drag & drop", () => {
  it("ustunning bo'sh pastki qismiga (o'ram nishoniga) tashlangan karta ko'chiriladi", async () => {
    const { result } = await renderBoard()
    const target = workflowColumnSortableId("work")

    act(() => result.current.dragDrop.handleDragStart(dragEvent("a")))
    act(() => result.current.dragDrop.handleDragOver(dragEvent("a", target)))
    expect(dealIds(result.current, "work")).toEqual(["a"])

    await act(() => result.current.dragDrop.handleDragEnd(dragEvent("a", target)))
    expect(requestsTo("/move-stage")).toEqual(["/api/deals/a/move-stage"])
    expect(dealIds(result.current, "work")).toEqual(["a"])
  })

  it("birinchi ko'chirish tugamasdan boshlangan ikkinchi sudrash yo'qolmaydi", async () => {
    const { result } = await renderBoard()
    const moveOnServer = mocks.fetchWithCsrf.getMockImplementation()!
    let release = () => {}
    mocks.fetchWithCsrf.mockImplementationOnce(async (...args) => {
      await new Promise<void>((resolve) => (release = resolve))
      return moveOnServer(...args)
    })

    act(() => result.current.dragDrop.handleDragStart(dragEvent("a")))
    let firstDrop: Promise<void> = Promise.resolve()
    act(() => {
      firstDrop = result.current.dragDrop.handleDragEnd(dragEvent("a", "work"))
    })
    act(() => result.current.dragDrop.handleDragStart(dragEvent("b")))
    await act(async () => {
      release()
      await firstDrop
    })
    expect(result.current.dragDrop.activeDeal?.id).toBe("b")

    await act(() => result.current.dragDrop.handleDragEnd(dragEvent("b", "work")))
    expect(requestsTo("/move-stage")).toEqual(["/api/deals/a/move-stage", "/api/deals/b/move-stage"])
    expect(dealIds(result.current, "work")).toEqual(["a", "b"])
  })

  it("karta tashlangan joyida turadi va shu joy serverga yuboriladi", async () => {
    stages = { new: ["a", "b"], work: ["x", "y"] }
    const { result } = await renderBoard()
    let release = () => {}
    mocks.fetchWithCsrf.mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => (release = resolve))
      stages = { new: ["b"], work: ["x", "y", "a"] }
      return new Response("{}")
    })

    act(() => result.current.dragDrop.handleDragStart(dragEvent("a")))
    act(() => result.current.dragDrop.handleDragOver(dragEvent("a", "y")))
    expect(dealIds(result.current, "work")).toEqual(["x", "a", "y"])
    let drop: Promise<void> = Promise.resolve()
    act(() => {
      drop = result.current.dragDrop.handleDragEnd(dragEvent("a", "y"))
    })

    expect(dealIds(result.current, "work")).toEqual(["x", "y", "a"])
    expect(dealIds(result.current, "new")).toEqual(["b"])
    expect(JSON.parse(mocks.fetchWithCsrf.mock.calls[0][1].body)).toEqual({ stageId: "work", afterDealId: "y" })
    await act(async () => {
      release()
      await drop
    })
    expect(dealIds(result.current, "work")).toEqual(["x", "y", "a"])
  })

  it("server rad etsa karta qaytadi va server aytgan sabab ko'rsatiladi", async () => {
    const { result } = await renderBoard()
    mocks.fetchWithCsrf.mockImplementation(async () => new Response(JSON.stringify({ error: "Ruxsat yo'q" }), { status: 403 }))

    act(() => result.current.dragDrop.handleDragStart(dragEvent("a")))
    act(() => result.current.dragDrop.handleDragOver(dragEvent("a", "work")))
    await act(() => result.current.dragDrop.handleDragEnd(dragEvent("a", "work")))
    expect(dealIds(result.current, "new")).toEqual(["a", "b", "c"])
    expect(dealIds(result.current, "work")).toEqual([])

    act(() => result.current.dragDrop.handleDragStart(dragEvent("a")))
    await act(() => result.current.dragDrop.handleDragEnd(dragEvent("a", "b")))
    expect(dealIds(result.current, "new")).toEqual(["a", "b", "c"])
    expect(mocks.toastError.mock.calls).toEqual([["Ruxsat yo'q"], ["Ruxsat yo'q"]])
  })

  it("taxta yangilangandan keyin bekor qilingan sudrash eski ustunlarni qaytarmaydi", async () => {
    const { result } = await renderBoard()

    act(() => result.current.dragDrop.handleDragStart(dragEvent("b")))
    stages = { new: ["b", "c"], work: ["a"] }
    await act(() => result.current.kanban.fetchBoard())
    act(() => result.current.dragDrop.handleDragCancel(dragEvent("b")))

    expect(dealIds(result.current, "new")).toEqual(["b", "c"])
    expect(dealIds(result.current, "work")).toEqual(["a"])
  })

  it("ustun ichidagi tartib saqlanadi, qidiruv paytida esa saqlanmaydi", async () => {
    const { result } = await renderBoard()

    act(() => result.current.dragDrop.handleDragStart(dragEvent("a")))
    await act(() => result.current.dragDrop.handleDragEnd(dragEvent("a", "b")))
    expect(JSON.parse(mocks.fetchWithCsrf.mock.calls[0][1].body)).toEqual({
      stageId: "new",
      orderedIds: ["b", "a", "c"],
    })

    act(() => result.current.kanban.setSearchQuery("x"))
    act(() => result.current.dragDrop.handleDragStart(dragEvent("a")))
    await act(() => result.current.dragDrop.handleDragEnd(dragEvent("a", "b")))
    expect(requestsTo("/reorder")).toHaveLength(1)
    expect(mocks.toastInfo).toHaveBeenCalledOnce()
  })
})

describe("deals board refresh", () => {
  it("yangilashda \"Yana yuklash\" bilan ochilgan kartalar yo'qolmaydi", async () => {
    const all = Array.from({ length: 170 }, (_, index) => `d${index}`)
    const board = mocks.request.getMockImplementation()!
    mocks.request.mockImplementation(async (url: string) => {
      if (!url.startsWith("/api/deals/kanban")) return board(url)
      boardUrls.push(url)
      const params = new URL(url, "http://localhost").searchParams
      const start = Number(params.get("cursor") ?? 0)
      const end = start + Number(params.get("limit") ?? 50)
      stages = { new: all.slice(start, end), work: [] }
      const response = boardResponse(url)
      const hasMore = end < all.length
      return { columns: response.columns.map((column) => ({ ...column, hasMore, nextCursor: hasMore ? String(end) : null })) }
    })
    const { result } = await renderBoard()
    expect(dealIds(result.current, "new")).toHaveLength(50)

    await act(() => result.current.kanban.loadMoreColumn("new"))
    await act(() => result.current.kanban.loadMoreColumn("new"))
    expect(dealIds(result.current, "new")).toHaveLength(150)

    boardUrls = []
    await act(() => result.current.kanban.fetchBoard())
    // API bir so'rovda 100 tagacha beradi: qolgan 50 tasi shu ustunning keyingi sahifasidan olinadi
    const requested = boardUrls.map((url) => new URL(url, "http://localhost").searchParams)
    expect(requested.map((params) => [params.get("stageId"), params.get("cursor"), params.get("limit")])).toEqual([
      [null, null, "100"],
      ["new", "100", "50"],
    ])
    expect(dealIds(result.current, "new")).toEqual(all.slice(0, 150))

    await act(() => result.current.kanban.loadMoreColumn("new"))
    expect(dealIds(result.current, "new")).toEqual(all)
  })

  it("realtime xabarlari bitta yangilashga yig'iladi va sudrash tugashini kutadi", () => {
    vi.useFakeTimers()
    try {
      const refresh = vi.fn(async () => {})
      const { rerender } = renderHook(({ dragging }) => useDealsRealtime("ws-1", dragging, refresh), {
        initialProps: { dragging: true },
      })
      const { onDealUpdate } = mocks.usePusher.mock.calls.at(-1)![0]
      act(() => {
        onDealUpdate()
        onDealUpdate()
      })
      act(() => void vi.advanceTimersByTime(2000))
      expect(refresh).not.toHaveBeenCalled()

      rerender({ dragging: false })
      act(() => void vi.advanceTimersByTime(2000))
      expect(refresh).toHaveBeenCalledOnce()
    } finally {
      vi.useRealTimers()
    }
  })

  it("jarayondagi bitimlar soni, qiymati va kechikkanlariga yopiq bosqichlar qo'shilmaydi", () => {
    const column = (id: string, stageType: "normal" | "won", totalDeals: number) =>
      ({ id, title: id, stageType, deals: [], totalDeals, overdueDeals: 1, totalsByCurrency: { UZS: totalDeals * 100 } }) as unknown as DealColumn
    const { result } = renderHook(() =>
      useBoardFilters({ columns: [column("new", "normal", 2), column("won", "won", 5)], showClosedDeals: true })
    )

    expect(result.current.filteredColumns).toHaveLength(2)
    expect(result.current.totalDealsCount).toBe(2)
    expect(result.current.totalsByCurrency).toEqual({ UZS: 200 })
    expect(result.current.overdueCount).toBe(1)
  })
})

describe("deals board filters", () => {
  it("yashirilgan yopiq ustunda haqiqiy son qoladi, kechikkanlar serverdan olinadi", () => {
    const column = (id: string, stageType: "normal" | "won", overdueDeals: number) =>
      ({ id, title: id, stageType, deals: [{ id: `${id}-1` }], totalDeals: 70, overdueDeals, hasMore: true }) as unknown as DealColumn
    const { result } = renderHook(() =>
      useBoardFilters({ columns: [column("new", "normal", 12), column("won", "won", 5)], showClosedDeals: false })
    )

    expect(result.current.filteredColumns[1]).toMatchObject({ deals: [], totalDeals: 70, closedHidden: true, hasMore: false })
    expect(result.current.overdueCount).toBe(12)
  })

  it("havoladagi filtrlar ko'rinadi va tozalanadi, voronka almashsa eski bosqich qolmaydi", async () => {
    mocks.params = new URLSearchParams(
      "pipelineId=p1&showClosed=true&stageId=work&status=won&dateField=closedAt&period=thisMonth&tzOffsetMinutes=-300&id=a"
    )
    const { result } = await renderBoard()
    expect(result.current.kanban.urlFilterLabels).toEqual(["Bosqich: work", "Holat: yutilgan", "Yopilgan: shu oy"])
    expect(result.current.kanban.isFiltered).toBe(true)

    act(() => result.current.kanban.clearUrlFilters())
    expect(mocks.replace.mock.lastCall![0]).toBe("/deals?pipelineId=p1&showClosed=true&id=a")

    act(() => result.current.kanban.setActivePipelineId("p2"))
    const params = new URL(mocks.replace.mock.lastCall![0], "http://localhost").searchParams
    expect([params.get("pipelineId"), params.get("stageId"), params.get("id"), params.get("status")]).toEqual(["p2", null, null, "won"])
  })
})

describe("deals board load errors", () => {
  it.each([
    ["/api/pipelines", "Voronkalarni yuklashda xatolik"],
    ["/api/deals/kanban", "Doska ma'lumotlarini yuklashda xatolik"],
  ])("%s yuklanmasa bo'sh taxta emas, xato va qayta urinish chiqadi", async (failingUrl, message) => {
    const respond = mocks.request.getMockImplementation()!
    mocks.request.mockImplementation(async (url: string) => {
      if (url.startsWith(failingUrl)) throw new Error("500")
      return respond(url)
    })
    const { result } = renderHook(() => useBoard(), { wrapper })
    await waitFor(() => expect(result.current.kanban.loadError).toBe(message))

    mocks.request.mockImplementation(respond)
    act(() => result.current.kanban.retryLoad())
    await waitFor(() => expect(result.current.kanban.columns).toHaveLength(2))
    expect(result.current.kanban.loadError).toBeNull()
  })
})

it("tanlash huquqi yo'qolsa belgilangan bitimlar tanlovdan chiqadi", () => {
  const { result, rerender } = renderHook(({ canSelect }) => useBulkActions(vi.fn(), canSelect), {
    initialProps: { canSelect: true },
  })
  act(() => result.current.toggleDealSelection("a", true))
  expect(result.current.selectedDeals.size).toBe(1)

  rerender({ canSelect: false })
  rerender({ canSelect: true })
  expect(result.current.selectedDeals.size).toBe(0)
})

describe("deals board search", () => {
  it("qidiruvni serverga yuboradi va javob kelguncha oldingi taxtani ko'rsatib turadi", async () => {
    const { result } = await renderBoard()

    let release = () => {}
    mocks.request.mockImplementationOnce(async (url: string) => {
      boardUrls.push(url)
      await new Promise<void>((resolve) => (release = resolve))
      return boardResponse(url)
    })

    act(() => result.current.kanban.setSearchQuery("  c "))
    await waitFor(() => expect(boardUrls).toHaveLength(2))
    expect(new URL(boardUrls[1], "http://localhost").searchParams.get("search")).toBe("c")
    expect(result.current.kanban.isLoading).toBe(true)
    expect(dealIds(result.current, "new")).toEqual(["a", "b", "c"])

    act(() => release())
    await waitFor(() => expect(dealIds(result.current, "new")).toEqual(["c"]))
    expect(result.current.kanban.totalDealsCount).toBe(1)
  })
})
