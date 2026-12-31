import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { SWRConfig } from "swr"
import "@testing-library/jest-dom"

import PipelinesSettings from "@/components/settings/PipelinesSettings"

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
  confirmAsync: vi.fn<(options: { message: string }) => Promise<boolean>>(async () => true),
}))
vi.mock("@/lib/client/api", () => ({ api: { request: mocks.request } }))
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirmDialog: () => ({ confirmAsync: mocks.confirmAsync }) }))
vi.mock("sonner", () => ({ toast: { error: mocks.toastError, success: mocks.toastSuccess } }))
// Radix Select/Menu jsdom'da ochilmaydi — oddiy elementlar bilan almashtiramiz
vi.mock("@/components/ui/select", () => ({
  Select: ({ value, onValueChange, children }: { value: string; onValueChange: (v: string) => void; children: React.ReactNode }) => (
    <select value={value} onChange={(e) => onValueChange(e.target.value)}>
      {children}
    </select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  SelectItem: ({ value, children }: { value: string; children: React.ReactNode }) => <option value={value}>{children}</option>,
}))
vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  DropdownMenuTrigger: () => null,
  DropdownMenuContent: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  DropdownMenuItem: ({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) => (
    <button onClick={onClick}>{children}</button>
  ),
}))

const stage = (id: string, name: string, order: number, stageType = "normal") => ({ id, name, color: "#000000", order, stageType })
const branchUnit = { id: "ou-branch", name: "Chilonzor filiali", type: "BRANCH", parentId: "ou-root" }

let pipelines: Array<Record<string, unknown>>

function renderSettings(props: React.ComponentProps<typeof PipelinesSettings> = {}) {
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <PipelinesSettings {...props} />
    </SWRConfig>
  )
}

describe("PipelinesSettings", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    pipelines = [
      {
        id: "p-1",
        name: "Savdo",
        entityType: "deals",
        departmentId: null,
        orgUnitId: "ou-branch",
        orgUnit: branchUnit,
        // Eski xatodan qolgan takror raqamlar
        stages: [stage("s-1", "Yangi", 1), stage("s-2", "Taklif", 2), stage("s-3", "Muzokara", 2)],
      },
      {
        id: "p-2",
        name: "Uzun voronka",
        entityType: "deals",
        departmentId: null,
        orgUnitId: null,
        orgUnit: null,
        stages: Array.from({ length: 12 }, (_, i) => stage(`l-${i}`, `Qadam ${i + 1}`, i + 1)),
      },
    ]
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        Response.json(
          url === "/api/org-structure"
            ? {
                flatUnits: [
                  { id: "ou-root", name: "Workspace", type: "ROOT", parentId: null },
                  branchUnit,
                  { id: "ou-dep", name: "Birinchi bo'lim", type: "DEPARTMENT", parentId: "ou-branch" },
                ],
              }
            : { pipelines }
        )
      )
    )
    mocks.request.mockResolvedValue({})
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  const pipelinePicker = () => screen.getByDisplayValue(/bosqich\)$/)
  const lastRequest = () => {
    const [url, init] = mocks.request.mock.calls[mocks.request.mock.calls.length - 1]
    return { url, method: init.method, body: init.body && JSON.parse(init.body) }
  }

  it("nom o'zgarganda voronkani boshqa bo'limga o'tkazmaydi va yangi nomni ko'rsatadi", async () => {
    renderSettings()
    fireEvent.click(await screen.findByText("Nomini o'zgartirish"))
    await screen.findAllByText("Birinchi bo'lim")
    // Filial voronkasining joriy bo'g'ini tanlangan turadi
    expect(screen.getByDisplayValue("Chilonzor filiali")).toBeInTheDocument()

    mocks.request.mockImplementation(async () => {
      pipelines = [{ ...pipelines[0], name: "B2B savdo" }, pipelines[1]]
      return {}
    })
    fireEvent.change(screen.getByLabelText("Voronka nomi"), { target: { value: "B2B savdo" } })
    fireEvent.click(screen.getByRole("button", { name: "Voronkani saqlash" }))

    expect(await screen.findByText("Bosqichlar — B2B savdo")).toBeInTheDocument()
    expect(lastRequest()).toEqual({ url: "/api/pipelines/p-1", method: "PATCH", body: { name: "B2B savdo" } })

    fireEvent.click(screen.getByText("Nomini o'zgartirish"))
    expect(screen.getByLabelText("Voronka nomi")).toHaveValue("B2B savdo")
  })

  it("lid voronkasini o'chirish oynasi server qoidasini aytadi", async () => {
    const [first, second] = pipelines
    const message = async () => {
      renderSettings()
      // Birinchisi voronkaniki, qolganlari jadvaldagi bosqichlarniki
      fireEvent.click((await screen.findAllByText("O'chirish"))[0])
      await waitFor(() => expect(mocks.confirmAsync).toHaveBeenCalled())
      const [[options]] = mocks.confirmAsync.mock.calls
      mocks.confirmAsync.mockClear()
      cleanup()
      return options.message
    }

    pipelines = [{ ...first, entityType: "leads" }, { ...second, entityType: "leads" }]
    expect(await message()).toMatch(/o'z bosqichlarida lid bo'lsa, o'chirib bo'lmaydi.*boshqa lid voronkalarida qoladi\.$/)

    // Yagona lid voronkasi: boshqa voronkada qolishini va'da qilmaydi
    pipelines = [{ ...first, entityType: "leads" }, second]
    expect(await message()).toMatch(/o'chib ketmaydi\.$/)

    pipelines = [first, second]
    expect(await message()).toMatch(/Unda faol bitim yoki lidlar bo'lsa, o'chirib bo'lmaydi\.$/)
  })

  it("voronkani bo'limdan chiqarish mumkin", async () => {
    renderSettings()
    fireEvent.click(await screen.findByText("Nomini o'zgartirish"))
    await screen.findAllByText("Birinchi bo'lim")
    expect(screen.getAllByText("Bo'limsiz").length).toBeGreaterThan(0)

    fireEvent.change(screen.getByDisplayValue("Chilonzor filiali"), { target: { value: "ou-root" } })
    fireEvent.click(screen.getByRole("button", { name: "Voronkani saqlash" }))

    await waitFor(() => expect(lastRequest().body).toEqual({ name: "Savdo", orgUnitId: "ou-root" }))
  })

  it("ikkinchi sahifadan qisqa voronkaga o'tganda ro'yxat bo'sh qolmaydi", async () => {
    renderSettings()
    await screen.findByText("Taklif")
    fireEvent.change(pipelinePicker(), { target: { value: "p-2" } })
    await screen.findByText("Qadam 1")
    const pager = screen.getByText("1 / 2").parentElement as HTMLElement
    fireEvent.click(within(pager).getAllByRole("button")[2])
    expect(await screen.findByText("Qadam 12")).toBeInTheDocument()

    fireEvent.change(pipelinePicker(), { target: { value: "p-1" } })
    expect(await screen.findByText("Taklif")).toBeInTheDocument()
  })

  it("tartib sifatida o'rinni ko'rsatadi va soxta belgilash ustunlari yo'q", async () => {
    renderSettings()
    const row = (await screen.findByText("Muzokara")).closest("tr") as HTMLElement

    expect(within(row).getByText("3")).toBeInTheDocument()
    expect(screen.queryByRole("checkbox")).toBeNull()

    fireEvent.click(within(row).getByText("Tahrirlash"))
    fireEvent.change(screen.getByLabelText("Tartib"), { target: { value: "1" } })
    fireEvent.click(screen.getByRole("button", { name: "Saqlash" }))
    await waitFor(() => expect(lastRequest()).toEqual({ url: "/api/stages/s-3", method: "PATCH", body: { order: 1 } }))
  })

  it("bosqich turi o'zgarganda nechta bitim holati o'zgarganini aytadi", async () => {
    renderSettings()
    const row = (await screen.findByText("Taklif")).closest("tr") as HTMLElement
    fireEvent.click(within(row).getByText("Tahrirlash"))

    const typeSelect = within(screen.getByRole("dialog")).getByRole("combobox")
    fireEvent.change(typeSelect, { target: { value: "won" } })
    mocks.request.mockResolvedValue({ stage: { id: "s-2", updatedDealsCount: 4 } })
    fireEvent.click(screen.getByRole("button", { name: "Saqlash" }))

    await waitFor(() => expect(mocks.toastSuccess).toHaveBeenCalledWith(expect.stringContaining("4 ta bitim")))
    expect(lastRequest().body).toEqual({ stageType: "won" })
  })

  it("yangi voronka turi nomidan taxmin qilinmaydi, tanlangani yuboriladi", async () => {
    renderSettings()
    await screen.findByText("Taklif")
    expect(screen.getByTitle("Voronka turi")).toHaveTextContent("Bitimlar")

    fireEvent.change(screen.getByLabelText("Yangi voronka"), { target: { value: "Liderlar" } })
    fireEvent.click(screen.getByRole("button", { name: "Qo'shish" }))
    await waitFor(() => expect(lastRequest().body).toMatchObject({ name: "Liderlar", entityType: "deals" }))

    await waitFor(() => expect(screen.getByLabelText("Yangi voronka")).toHaveValue(""))
    fireEvent.change(screen.getByLabelText("Yangi voronka"), { target: { value: "Yangi mijozlar" } })
    fireEvent.change(screen.getAllByDisplayValue("Bitimlar")[0], { target: { value: "leads" } })
    fireEvent.click(screen.getByRole("button", { name: "Qo'shish" }))
    await waitFor(() => expect(lastRequest().body).toMatchObject({ name: "Yangi mijozlar", entityType: "leads" }))
  })

  it("yaratilgan voronkani tanlaydi, noto'g'ri rangni esa saqlamaydi", async () => {
    renderSettings()
    await screen.findByText("Taklif")
    mocks.request.mockImplementation(async () => {
      pipelines = [...pipelines, { ...pipelines[0], id: "p-3", name: "Ulgurji", stages: [stage("u-1", "Boshlanish", 1)] }]
      return { pipeline: { id: "p-3" } }
    })
    fireEvent.change(screen.getByLabelText("Yangi voronka"), { target: { value: "Ulgurji" } })
    fireEvent.click(screen.getByRole("button", { name: "Qo'shish" }))
    expect(await screen.findByText("Bosqichlar — Ulgurji")).toBeInTheDocument()

    mocks.request.mockClear()
    fireEvent.click(within(screen.getByText("Boshlanish").closest("tr") as HTMLElement).getByText("Tahrirlash"))
    fireEvent.change(screen.getAllByDisplayValue("#000000")[1], { target: { value: "qizil" } })
    fireEvent.click(screen.getByRole("button", { name: "Saqlash" }))
    expect(mocks.toastError).toHaveBeenCalledWith(expect.stringContaining("Rang noto'g'ri"))
    expect(mocks.request).not.toHaveBeenCalled()
  })

  it("bosqichni boshqa voronkaga qo'shganda o'sha voronkani ochadi, Enter ham saqlaydi", async () => {
    renderSettings()
    await screen.findByText("Taklif")
    fireEvent.click(screen.getByRole("button", { name: "Yangi bosqich" }))
    const dialog = screen.getByRole("dialog")
    fireEvent.change(within(dialog).getAllByRole("combobox")[0], { target: { value: "p-2" } })
    fireEvent.change(within(dialog).getByLabelText("Bosqich nomi"), { target: { value: "Yakun" } })
    fireEvent.submit(within(dialog).getByLabelText("Bosqich nomi"))

    expect(await screen.findByText("Bosqichlar — Uzun voronka")).toBeInTheDocument()
    expect(lastRequest()).toMatchObject({ url: "/api/pipelines/p-2/stages", method: "POST", body: { name: "Yakun" } })
  })

  it("qidiruv topmasa \"bosqich yo'q\" demaydi, 50 talik sahifadan qaytish mumkin", async () => {
    renderSettings()
    await screen.findByText("Taklif")
    fireEvent.change(pipelinePicker(), { target: { value: "p-2" } })
    fireEvent.change(await screen.findByDisplayValue("10"), { target: { value: "50" } })
    expect(await screen.findByText("Qadam 12")).toBeInTheDocument()
    expect(screen.getByDisplayValue("50")).toBeInTheDocument()

    fireEvent.change(screen.getByPlaceholderText("Bosqich bo'yicha qidirish..."), { target: { value: "zzz" } })
    expect(await screen.findByText(/bosqich topilmadi/)).toBeInTheDocument()
    expect(screen.queryByText(/Bosqichlar yo'q/)).toBeNull()
  })

  it("faqat ko'rish huquqida o'zgartirish tugmalarini ko'rsatmaydi", async () => {
    renderSettings({
      permissions: {
        createPipeline: false,
        editPipeline: false,
        deletePipeline: false,
        createStage: false,
        editStage: false,
        deleteStage: false,
      },
    })
    await screen.findByText("Taklif")

    expect(screen.queryByLabelText("Yangi voronka")).toBeNull()
    expect(screen.queryByText("Nomini o'zgartirish")).toBeNull()
    expect(screen.queryByText("Tahrirlash")).toBeNull()
    expect(screen.queryByText("O'chirish")).toBeNull()
    expect(screen.getByRole("button", { name: "Yangi bosqich" })).toBeDisabled()
  })

  it("bo'sh nomni saqlatmaydi, server xatosini esa oyna ustida ko'rsatadi", async () => {
    renderSettings()
    const row = (await screen.findByText("Taklif")).closest("tr") as HTMLElement
    fireEvent.click(within(row).getByText("Tahrirlash"))

    fireEvent.change(screen.getByLabelText("Bosqich nomi"), { target: { value: "  " } })
    expect(screen.getByRole("button", { name: "Saqlash" })).toBeDisabled()

    mocks.request.mockRejectedValue(new Error("Ruxsat yo'q"))
    fireEvent.change(screen.getByLabelText("Bosqich nomi"), { target: { value: "Taklif yuborildi" } })
    fireEvent.click(screen.getByRole("button", { name: "Saqlash" }))
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("Ruxsat yo'q"))
    expect(screen.getByLabelText("Bosqich nomi")).toBeInTheDocument()
  })
})
