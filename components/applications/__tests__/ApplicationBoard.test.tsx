import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import type { DndContextProps, DragEndEvent } from "@dnd-kit/core"
import { SWRConfig } from "swr"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom"

const mocks = vi.hoisted(() => ({
  dnd: { current: null as DndContextProps | null },
  params: { current: "" },
  replace: vi.fn(),
  request: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}))

vi.mock("@dnd-kit/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@dnd-kit/core")>()
  return {
    ...actual,
    DndContext: (props: DndContextProps) => {
      mocks.dnd.current = props
      return <actual.DndContext {...props} />
    },
  }
})
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: mocks.replace }),
  useSearchParams: () => new URLSearchParams(mocks.params.current),
}))
vi.mock("sonner", () => ({ toast: mocks.toast }))
vi.mock("@/lib/client/fetch-with-csrf", () => ({ fetchWithCsrf: mocks.request }))
vi.mock("@/lib/client/hooks/use-workspace-settings", () => ({
  useWorkspaceSettings: () => ({ isEnabled: () => true }),
}))
vi.mock("@/components/shared/RandevuPdfUpload", () => ({
  RandevuPdfUpload: ({ onDataExtracted }: { onDataExtracted: (data: object) => void }) => (
    <button type="button" onClick={() => onDataExtracted({})}>
      randevu yuklash
    </button>
  ),
}))

import { ApplicationBoard } from "@/components/applications/ApplicationBoard"
import { workflowColumnSortableId } from "@/components/kanban/SortableWorkflowKanbanColumn"
import { ConfirmProvider } from "@/components/ui/confirm-dialog"

const application = {
  id: "app-1",
  status: "PREPARING",
  notes: "eski izoh",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  statusChangedAt: "2026-01-01T00:00:00.000Z",
  submittedAt: null,
  acceptedAt: null,
  contact: { id: "c-1", name: "Ali Valiyev", email: null, phone: null, avatarUrl: null },
  university: { id: "u-1", name: "Ankara", city: "Ankara" },
  program: { id: "p-1", name: "Tibbiyot", degree: "Bakalavr" },
  paymentCount: 0,
}
const board = {
  pipeline: { id: "pipe-1", name: "Hujjatlar", orgUnitId: null, departmentId: null },
  columns: [
    { status: "PREPARING", title: "Tayyorlanmoqda", color: "#94a3b8", stageType: "normal", pipelineStageId: "stage-1", applications: [application] },
    { status: "SUBMITTED", title: "Topshirildi", color: "#94a3b8", stageType: "normal", pipelineStageId: null, applications: [] },
  ],
}

const ALL = { applications: { view: true, create: true, edit: true, delete: true }, deal_stages: { edit: true } }
const boardFetches = () => vi.mocked(fetch).mock.calls.filter(([url]) => url === "/api/applications/board").length

async function openBoard(permissions: Record<string, Record<string, boolean>> = ALL, data: object = board) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => Response.json(url === "/api/me/permissions" ? { permissions } : data))
  )
  render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <ConfirmProvider>
        <ApplicationBoard />
      </ConfirmProvider>
    </SWRConfig>
  )
  await screen.findByText("Tayyorlanmoqda")
}

describe("ApplicationBoard", () => {
  beforeEach(() => {
    mocks.params.current = ""
    mocks.replace.mockReset()
    mocks.request.mockReset().mockImplementation(async () => Response.json({}))
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it("offers a retry when the board cannot be loaded, and then opens the linked application", async () => {
    mocks.params.current = "id=app-1"
    let failing = true
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/me/permissions") return Response.json({ permissions: ALL })
        return failing ? Response.json({ error: "Server xatosi" }, { status: 500 }) : Response.json(board)
      })
    )
    render(
      <SWRConfig value={{ provider: () => new Map() }}>
        <ConfirmProvider>
          <ApplicationBoard />
        </ConfirmProvider>
      </SWRConfig>
    )
    const retry = await screen.findByRole("button", { name: "Qayta urinish" })
    expect(screen.queryByText("0 ta bosqich")).not.toBeInTheDocument()

    failing = false
    fireEvent.click(retry)
    expect(await screen.findByRole("dialog", { name: "Ali Valiyev" })).toBeInTheDocument()
  })

  it("moves a card to the column it is dropped on and shows the new dates", async () => {
    const submittedAt = "2026-03-05T12:00:00.000Z"
    mocks.request.mockImplementation(async () =>
      Response.json({ application: { submittedAt, acceptedAt: null, statusChangedAt: submittedAt } })
    )
    await openBoard()

    await act(async () => {
      mocks.dnd.current?.onDragEnd?.({
        active: { id: "app-1" },
        over: { id: workflowColumnSortableId("SUBMITTED") },
      } as unknown as DragEndEvent)
    })

    const [url, init] = mocks.request.mock.calls[0]
    expect(url).toBe("/api/applications/app-1")
    expect(JSON.parse(init.body)).toEqual({ status: "SUBMITTED" })

    fireEvent.click(screen.getAllByText("Ali Valiyev")[0])
    const tile = (await screen.findByText("Topshirilgan")).parentElement
    expect(tile).toHaveTextContent("5-mar, 2026")
  })

  it("shows the dragged card outside its column, which would clip it", async () => {
    await openBoard()
    await screen.findByRole("button", { name: "Yangi ariza" })
    const card = screen.getByText("Universitet").closest<HTMLElement>('[aria-roledescription="draggable"]')!

    card.focus()
    fireEvent.keyDown(card, { key: " ", code: "Space" })

    await waitFor(() => expect(screen.getAllByText("Universitet")).toHaveLength(2))
    const copy = screen.getAllByText("Universitet").find((node) => !card.contains(node))
    expect(copy?.closest(".overflow-x-auto")).toBeNull()
  })

  it("tells a screen reader in Uzbek which column the card is over", async () => {
    await openBoard()

    const { announcements, screenReaderInstructions } = mocks.dnd.current!.accessibility!
    const over = { id: workflowColumnSortableId("SUBMITTED") }
    const dragged = { active: { id: "app-1" }, over } as unknown as DragEndEvent
    expect(screenReaderInstructions?.draggable).toContain("strelkalar")
    expect(announcements?.onDragOver(dragged)).toBe('Ali Valiyev arizasi "Topshirildi" bosqichi ustida.')
    expect(announcements?.onDragEnd({ ...dragged, over: null })).toBe("Ali Valiyev arizasi o'z joyida qoldi.")
  })

  it.each([
    ["an editor", ALL],
    ["a viewer", { applications: { view: true } }],
  ])("opens a focused card with Enter for %s", async (_role, permissions) => {
    await openBoard(permissions)
    const card = screen.getByText("Universitet").closest<HTMLElement>('[aria-roledescription="draggable"]')!

    // false: brauzer shu bosish bilan oynadagi tugmani ham bosib yubormaydi
    expect(fireEvent.keyDown(card, { key: "Enter", code: "Enter" })).toBe(false)

    expect(await screen.findByRole("dialog", { name: "Ali Valiyev" })).toBeInTheDocument()
  })

  it("saves a renamed column to its pipeline stage", async () => {
    await openBoard()

    fireEvent.click(await screen.findByRole("button", { name: "Tayyorlanmoqda" }))
    expect(screen.queryByText("Tartib raqami")).not.toBeInTheDocument()
    fireEvent.change(screen.getByDisplayValue("Tayyorlanmoqda"), { target: { value: "Yangi nom" } })
    fireEvent.click(screen.getByRole("button", { name: "Saqlash" }))

    await waitFor(() => expect(boardFetches()).toBe(2))
    const [url, init] = mocks.request.mock.calls[0]
    expect([url, init.method]).toEqual(["/api/stages/stage-1", "PATCH"])
    expect(JSON.parse(init.body)).toEqual({ name: "Yangi nom", color: "#94a3b8" })
    // Voronka bosqichi yo'q ustunni saqlab bo'lmaydi
    expect(screen.getByRole("button", { name: "Topshirildi" })).toBeDisabled()
  })

  it("keeps typed notes when a randevu upload refreshes the board", async () => {
    await openBoard()
    await screen.findByRole("button", { name: "Yangi ariza" })

    fireEvent.click(screen.getAllByText("Ali Valiyev")[0])
    fireEvent.click(await screen.findByRole("tab", { name: "Eslatmalar" }))
    fireEvent.change(screen.getByDisplayValue("eski izoh"), { target: { value: "yangi izoh" } })
    fireEvent.click(screen.getByRole("tab", { name: "Hujjatlar" }))
    fireEvent.click(screen.getByRole("button", { name: "randevu yuklash" }))

    await waitFor(() => expect(boardFetches()).toBe(2))
    fireEvent.click(screen.getByRole("tab", { name: "Eslatmalar" }))
    expect(screen.getByDisplayValue("yangi izoh")).toBeInTheDocument()
  })

  it("asks before it closes an application with an unsaved note", async () => {
    await openBoard()
    await screen.findByRole("button", { name: "Yangi ariza" })

    fireEvent.click(screen.getAllByText("Ali Valiyev")[0])
    fireEvent.click(await screen.findByRole("tab", { name: "Eslatmalar" }))
    fireEvent.change(screen.getByDisplayValue("eski izoh"), { target: { value: "yangi izoh" } })
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })
    fireEvent.click(await screen.findByRole("button", { name: "Qolish" }))
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument())
    expect(screen.getByDisplayValue("yangi izoh")).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Bekor" }))
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Yopish" }))
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Ali Valiyev" })).not.toBeInTheDocument())
    expect(mocks.request).not.toHaveBeenCalled()
  })

  it("saves only the field that was changed", async () => {
    await openBoard()
    await screen.findByRole("button", { name: "Yangi ariza" })

    fireEvent.click(screen.getAllByText("Ali Valiyev")[0])
    fireEvent.click(await screen.findByRole("tab", { name: "Eslatmalar" }))
    fireEvent.change(screen.getByDisplayValue("eski izoh"), { target: { value: "yangi izoh" } })
    fireEvent.click(screen.getByRole("button", { name: "Saqlash" }))

    await waitFor(() => expect(mocks.request).toHaveBeenCalled())
    expect(JSON.parse(mocks.request.mock.calls[0][1].body)).toEqual({ notes: "yangi izoh" })
  })

  it("does not claim \"Saqlandi\" when saving failed", async () => {
    mocks.request.mockImplementation(async () => Response.json({ error: "Server xatosi" }, { status: 500 }))
    await openBoard()
    await screen.findByRole("button", { name: "Yangi ariza" })

    fireEvent.click(screen.getAllByText("Ali Valiyev")[0])
    fireEvent.click(await screen.findByRole("tab", { name: "Eslatmalar" }))
    fireEvent.change(screen.getByDisplayValue("eski izoh"), { target: { value: "yangi izoh" } })
    fireEvent.click(screen.getByRole("button", { name: "Saqlash" }))

    await waitFor(() => expect(mocks.request).toHaveBeenCalled())
    // SaveToggle "Saqlandi" matnini 650 ms dan keyin ko'rsatadi
    await act(() => new Promise((resolve) => setTimeout(resolve, 800)))
    expect(screen.queryByText("Saqlandi")).toBeNull()
    expect(screen.getByDisplayValue("yangi izoh")).toBeInTheDocument()
  })

  it("shows the randevu numbers saved for the customer", async () => {
    const contact = { ...application.contact, randevuRegistrationNumber: "2026-11-0000001", randevuDocumentNumber: "AB1234567" }
    await openBoard(ALL, {
      ...board,
      columns: [{ ...board.columns[0], applications: [{ ...application, contact }] }, board.columns[1]],
    })
    await screen.findByRole("button", { name: "Yangi ariza" })

    fireEvent.click(screen.getAllByText("Ali Valiyev")[0])
    fireEvent.click(await screen.findByRole("tab", { name: "Hujjatlar" }))
    expect(screen.getByText("2026-11-0000001")).toBeInTheDocument()
    expect(screen.getByText("AB1234567")).toBeInTheDocument()
  })

  it("deletes an application after a confirmation", async () => {
    await openBoard()
    await screen.findByRole("button", { name: "Yangi ariza" })

    fireEvent.click(screen.getAllByText("Ali Valiyev")[0])
    fireEvent.click(await screen.findByRole("button", { name: "O'chirish" }))
    const confirmation = await screen.findByRole("alertdialog")
    expect(mocks.request).not.toHaveBeenCalled()
    fireEvent.click(within(confirmation).getByRole("button", { name: "O'chirish" }))

    await waitFor(() => expect(boardFetches()).toBe(2))
    expect(mocks.request.mock.calls).toEqual([["/api/applications/app-1", { method: "DELETE" }]])
    expect(screen.queryByRole("dialog", { name: "Ali Valiyev" })).not.toBeInTheDocument()
  })

  it("shows only counts that exist on a card", async () => {
    await openBoard()

    expect(screen.getByText("0 ta to'lov")).toBeInTheDocument()
    expect(screen.queryByText("0/1")).not.toBeInTheDocument()
  })

  it("opens the application from a notification link and cleans the address on close", async () => {
    mocks.params.current = "id=app-1"
    await openBoard()

    expect(await screen.findByRole("dialog", { name: "Ali Valiyev" })).toBeInTheDocument()
    fireEvent.click(screen.getAllByRole("button", { name: "Yopish" })[0])

    expect(mocks.replace).toHaveBeenCalledWith("/applications")
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("says so when a link leads to a deleted application", async () => {
    mocks.params.current = "id=app-404"
    await openBoard()

    expect(mocks.toast.error).toHaveBeenCalledWith("Ariza topilmadi. U o'chirilgan bo'lishi mumkin")
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("removes a card that a colleague has already deleted", async () => {
    mocks.request.mockImplementation(async () => Response.json({ error: "Ariza topilmadi" }, { status: 404 }))
    await openBoard()
    await screen.findByRole("button", { name: "Yangi ariza" })

    fireEvent.click(screen.getAllByText("Ali Valiyev")[0])
    fireEvent.click(await screen.findByRole("button", { name: "O'chirish" }))
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "O'chirish" }))

    await waitFor(() => expect(boardFetches()).toBe(2))
    expect(screen.queryByRole("dialog", { name: "Ali Valiyev" })).not.toBeInTheDocument()
  })

  it("shows a viewer no actions that would end in an error", async () => {
    await openBoard({ applications: { view: true } })

    expect(screen.queryByRole("button", { name: "Yangi ariza" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Bosqichlar" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Qo'shish" })).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Tayyorlanmoqda" })).toBeDisabled()

    fireEvent.click(screen.getAllByText("Ali Valiyev")[0])
    await screen.findByRole("dialog", { name: "Ali Valiyev" })
    expect(screen.queryByRole("button", { name: "Saqlash" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "O'chirish" })).not.toBeInTheDocument()
    // Sarlavhadagi X va pastdagi tugma
    expect(screen.getAllByRole("button", { name: "Yopish" })).toHaveLength(2)
  })

  it("finds a card by a phone typed with spaces", async () => {
    const contact = { ...application.contact, phone: "+998901234567" }
    const [first, ...rest] = board.columns
    await openBoard(ALL, { ...board, columns: [{ ...first, applications: [{ ...application, contact }] }, ...rest] })
    const search = screen.getByRole("textbox")

    fireEvent.change(search, { target: { value: "90 123-45-67" } })
    expect(screen.getAllByText("Ali Valiyev").length).toBeGreaterThan(0)
    fireEvent.change(search, { target: { value: "90 999" } })
    expect(screen.queryByText("Ali Valiyev")).not.toBeInTheDocument()
  })

  it("finds a name whichever apostrophe it was saved or typed with", async () => {
    const contact = { ...application.contact, name: "G\u02BBulom To\u2018rayev" }
    const [first, ...rest] = board.columns
    await openBoard(ALL, { ...board, columns: [{ ...first, applications: [{ ...application, contact }] }, ...rest] })
    const search = screen.getByRole("textbox")

    fireEvent.change(search, { target: { value: "g'ulom to\u2019r" } })
    expect(screen.getAllByText(contact.name).length).toBeGreaterThan(0)
    fireEvent.change(search, { target: { value: "gulom" } })
    expect(screen.queryByText(contact.name)).not.toBeInTheDocument()
  })

  it("shows mentions by name while editing and keeps their ids when saved", async () => {
    const [first, ...rest] = board.columns
    await openBoard(ALL, {
      ...board,
      columns: [{ ...first, applications: [{ ...application, notes: "@[Vali Karimov](user-1) tekshirsin" }] }, ...rest],
    })
    fireEvent.click(screen.getAllByText("Ali Valiyev")[0])
    fireEvent.click(await screen.findByText("Eslatmalar"))

    const input = await screen.findByLabelText("Izoh")
    expect(input).toHaveValue("@Vali Karimov tekshirsin")
    fireEvent.change(input, { target: { value: "@Vali Karimov bugun tekshirsin" } })
    fireEvent.click(screen.getByRole("button", { name: "Saqlash" }))

    await waitFor(() => expect(mocks.request).toHaveBeenCalled())
    expect(JSON.parse(mocks.request.mock.calls[0][1].body)).toEqual({ notes: "@[Vali Karimov](user-1) bugun tekshirsin" })
  })

  it("shows a viewer the name of a mentioned employee without its id", async () => {
    const notes = "Pasportni @[Vali Karimov](user-1) tekshirsin"
    const [first, ...rest] = board.columns
    await openBoard(
      { applications: { view: true } },
      { ...board, columns: [{ ...first, applications: [{ ...application, notes }] }, ...rest] }
    )

    fireEvent.click(screen.getAllByText("Ali Valiyev")[0])
    fireEvent.click(await screen.findByText("Eslatmalar"))

    expect(await screen.findByLabelText("Izoh")).toHaveValue("Pasportni @Vali Karimov tekshirsin")
  })
})
