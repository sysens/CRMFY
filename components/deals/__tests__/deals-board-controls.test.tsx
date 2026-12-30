import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  toast: { error: vi.fn(), loading: vi.fn(() => "toast-1"), success: vi.fn() },
}))

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams("ownerId=u-1") }))
vi.mock("sonner", () => ({ toast: mocks.toast }))
vi.mock("@/components/ui/split-action-button", () => ({
  SplitActionButton: ({ items }: { items: { label: string; onClick: () => void }[] }) =>
    items.map((item) => <button key={item.label} onClick={item.onClick}>{item.label}</button>),
}))

import { BulkActionsBar } from "../BulkActionsBar"
import { AddStageDialog } from "../components/AddStageDialog"
import { BoardToolbar } from "../components/BoardToolbar"
import { SortableDealItem } from "../DealsSortable"
import type { Deal } from "../types"

describe("bulk actions bar", () => {
  const props = {
    selectedCount: 1,
    columns: [{ id: "s-1", title: "Yangi", color: "#fff", deals: [] }] as never,
    onMove: vi.fn(),
    onDelete: vi.fn(),
    onCancel: vi.fn(),
    isBulkMoving: false,
    isBulkDeleting: false,
  }

  it("faqat ruxsat berilgan amalni ko'rsatadi", () => {
    const { rerender } = render(<BulkActionsBar {...props} canMove canDelete={false} />)
    expect(screen.getByRole("combobox")).toBeTruthy()
    expect(screen.queryByRole("button", { name: /o'chirish/i })).toBeNull()

    rerender(<BulkActionsBar {...props} canMove={false} canDelete />)
    expect(screen.queryByRole("combobox")).toBeNull()
    expect(screen.getByRole("button", { name: /o'chirish/i })).toBeTruthy()
  })
})

it("bosqich yaratilayotganda Enter ikkinchi bosqichni yaratmaydi", () => {
  const onSubmit = vi.fn()
  const dialog = (isLoading: boolean) => (
    <AddStageDialog
      isOpen
      onOpenChange={vi.fn()}
      stageName="Taklif"
      onStageNameChange={vi.fn()}
      stageType="normal"
      onStageTypeChange={vi.fn()}
      onSubmit={onSubmit}
      isLoading={isLoading}
    />
  )
  const { rerender } = render(dialog(false))
  fireEvent.keyDown(screen.getByLabelText("Bosqich nomi"), { key: "Enter" })
  rerender(dialog(true))
  fireEvent.keyDown(screen.getByLabelText("Bosqich nomi"), { key: "Enter" })
  expect(onSubmit).toHaveBeenCalledOnce()
})

describe("board toolbar", () => {
  const props = {
    pipelines: [],
    activePipelineId: "p-1",
    setActivePipelineId: vi.fn(),
    searchQuery: "",
    setSearchQuery: vi.fn(),
    showClosedDeals: false,
    setShowClosedDeals: vi.fn(),
    dealsCount: 0,
    overdueCount: 0,
    totalsByCurrency: {},
  }

  beforeEach(() => {
    vi.clearAllMocks()
    window.URL.createObjectURL = vi.fn(() => "blob:1")
    window.URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {})
  })
  afterEach(() => vi.restoreAllMocks())

  it("ruxsat bo'lmasa yaratish, robotlar va eksport ko'rinmaydi", () => {
    render(<BoardToolbar {...props} canExport={false} />)
    expect(screen.queryByText("Robotlar")).toBeNull()
    expect(screen.queryByText("Yangi bitim")).toBeNull()
    expect(screen.getAllByRole("button")).toHaveLength(1)
  })

  it("qo'yilgan filtrlarni ko'rsatadi va tozalaydi", () => {
    const onClearFilters = vi.fn()
    render(<BoardToolbar {...props} canExport={false} filterLabels={["Holat: yutilgan"]} onClearFilters={onClearFilters} />)
    expect(screen.getByText("Holat: yutilgan")).toBeTruthy()

    fireEvent.click(screen.getByRole("button", { name: "Tozalash" }))
    expect(onClearFilters).toHaveBeenCalledOnce()
  })

  it("eksportni joriy filtrlar bilan fayl qilib yuklaydi, xatoda esa xabar beradi", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("id\n1"))
    render(<BoardToolbar {...props} canExport />)
    const exportButton = screen.getAllByRole("button")[1]

    fireEvent.click(exportButton)
    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledOnce())
    expect(fetchMock.mock.calls[0][0]).toBe("/api/deals/export?ownerId=u-1&pipelineId=p-1&showClosed=false")
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledOnce()

    fetchMock.mockResolvedValue(new Response("{}", { status: 500 }))
    fireEvent.click(exportButton)
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledOnce())
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledOnce()
  })
})

describe("deal card keyboard", () => {
  it("kartada Enter bitimni ochadi, belgilash katagida esa ochmaydi", () => {
    const onOpen = vi.fn()
    const deal = { id: "d-1", title: "Bitim", value: 0, currency: "UZS", createdAt: "2026-01-01T00:00:00.000Z" } as Deal
    render(
      <div onClick={onOpen}>
        <SortableDealItem deal={deal} isSelected={false} onSelect={vi.fn()} dragDisabled />
      </div>
    )

    fireEvent.keyDown(screen.getByRole("checkbox"), { key: "Enter", code: "Enter" })
    expect(onOpen).not.toHaveBeenCalled()

    const card = document.querySelector<HTMLElement>('[aria-roledescription="sortable"]')!
    expect(card.getAttribute("aria-disabled")).toBeNull()
    fireEvent.keyDown(card, { key: "Enter", code: "Enter" })
    expect(onOpen).toHaveBeenCalledOnce()
  })
})
