import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { useState } from "react"
import { SWRConfig } from "swr"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ fetchWithCsrf: vi.fn(), toastError: vi.fn(), toastInfo: vi.fn() }))

vi.mock("@/lib/client/fetch-with-csrf", () => ({ fetchWithCsrf: mocks.fetchWithCsrf }))
vi.mock("sonner", () => ({ toast: { error: mocks.toastError, info: mocks.toastInfo, success: vi.fn() } }))
vi.mock("@/components/Notes", () => ({ Notes: () => null }))
vi.mock("@/components/Timeline", () => ({ Timeline: () => null }))

import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { MemberPicker } from "@/components/ui/MemberPicker"
import { DealDetailModal } from "../DealDetailModal"

const deal = {
  id: "deal-1",
  title: "Katta bitim",
  pipelineId: "p1",
  stageId: "s1",
  ownerId: "user-2",
  owner: { id: "user-2", name: "Dilnoza", email: "dilnoza@crm.uz", avatarUrl: null },
  contact: { id: "c1", name: "Olim", email: null, phone: null },
  stage: { id: "s1", name: "Yangi", color: "#000" },
  valueCents: 150000,
  currency: "UZS",
  createdAt: "2026-01-01T00:00:00.000Z",
  status: "open",
  customFields: [],
  version: 1,
}

let responses: Record<string, () => Response>
const onClose = vi.fn()

/** Foydalanuvchi `user-1`; bitim egasi — `user-2` */
function renderModal(permissions: Record<string, boolean>) {
  responses["/api/me/permissions"] = () => Response.json({ permissions: { deals: permissions } })
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <DealDetailModal dealId="deal-1" onClose={onClose} />
    </SWRConfig>
  )
}

const input = () => screen.findByLabelText<HTMLInputElement>("Shahar")

beforeEach(() => {
  vi.clearAllMocks()
  mocks.fetchWithCsrf.mockImplementation(async () => Response.json({ success: true }))
  responses = {
    "/api/me": () => Response.json({ user: { id: "user-1" } }),
    "/api/deals/deal-1": () => Response.json({ deal }),
    "/api/custom-fields/definitions": () =>
      Response.json({ definitions: [{ id: "city", label: "Shahar", type: "text" }] }),
    "/api/pipelines/p1/stages": () => Response.json({ stages: [deal.stage] }),
  }
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => responses[url.split("?")[0]]?.() ?? Response.json({}))
  )
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("DealDetailModal", () => {
  it("bitim yuklanmasa sababini ko'rsatadi va qayta urinishda ochadi", async () => {
    responses["/api/deals/deal-1"] = () => Response.json({ error: "x" }, { status: 500 })
    renderModal({ view: true })
    expect(await screen.findByText("Bitim ochilmadi")).toBeTruthy()

    responses["/api/deals/deal-1"] = () => Response.json({ deal })
    fireEvent.click(screen.getByRole("button", { name: "Qayta urinish" }))
    expect((await screen.findAllByText("Katta bitim")).length).toBeGreaterThan(0)
    expect(screen.queryByText("Bitim ochilmadi")).toBeNull()
  })

  it.each([
    [403, "Bu bitimga ruxsatingiz yo'q"],
    [404, "Bitim topilmadi yoki o'chirilgan"],
  ])("%i javobda aniq sababni aytadi va foydasiz qayta urinishni taklif qilmaydi", async (status, reason) => {
    responses["/api/deals/deal-1"] = () => Response.json({ error: "x" }, { status })
    renderModal({ view: true })
    expect(await screen.findByText(reason)).toBeTruthy()
    expect(mocks.toastError.mock.calls).toEqual([[reason]])
    expect(screen.queryByRole("button", { name: "Qayta urinish" })).toBeNull()
  })

  it("yopilgach fokus oynani ochgan kartaga qaytadi", async () => {
    function Board() {
      const [opened, setOpened] = useState(false)
      return (
        <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
          <button onClick={() => setOpened(true)}>karta</button>
          {opened ? <DealDetailModal dealId="deal-1" onClose={() => setOpened(false)} /> : null}
        </SWRConfig>
      )
    }
    render(<Board />)
    const card = screen.getByRole("button", { name: "karta" })
    card.focus()
    fireEvent.click(card)
    await input()
    await waitFor(() => expect(document.activeElement?.closest('[role="dialog"]')).toBeTruthy())

    fireEvent.click(screen.getAllByText("Yopish")[0])
    await waitFor(() => expect(document.activeElement).toBe(card))
  })

  it("boshqaning bitimini *_all huquqisiz faqat ko'rsatadi", async () => {
    renderModal({ view: true, edit: true, delete: true })
    expect((await input()).disabled).toBe(true)
    expect(screen.queryByRole("button", { name: "Tahrirlash" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Bitimni o'chirish" })).toBeNull()
  })

  it("o'z bitimini tahrirlashga ruxsat beradi", async () => {
    responses["/api/me"] = () => Response.json({ user: { id: "user-2" } })
    renderModal({ view: true, edit: true })
    await waitFor(async () => expect((await input()).disabled).toBe(false))
    expect(screen.getByRole("button", { name: "Tahrirlash" })).toBeTruthy()
  })

  it("mijozning email'i bo'lmasa xodimnikini, qiymatda esa valyutani ikki marta ko'rsatmaydi", async () => {
    renderModal({ view: true })
    expect(await screen.findByText("Email kiritilmagan")).toBeTruthy()
    expect(screen.queryByText("dilnoza@crm.uz")).toBeNull()
    expect(document.body.textContent?.match(/UZS|so'm/g)).toHaveLength(1)
  })

  it("holatni o'zbekcha ko'rsatadi", async () => {
    renderModal({ view: true })
    expect(await screen.findByText("Ochiq")).toBeTruthy()
    expect(screen.queryByText("open")).toBeNull()
  })

  it("o'chirish sanog'i tugamay oyna yopilsa bitim o'chmaganini aytadi", async () => {
    renderModal({ view: true, delete: true, delete_all: true })
    fireEvent.click(await screen.findByText("Bitimni o'chirish"))
    fireEvent.click(screen.getAllByText("Yopish")[0])
    expect(onClose).toHaveBeenCalledOnce()
    expect(mocks.toastInfo).toHaveBeenCalledOnce()
    expect(mocks.fetchWithCsrf).not.toHaveBeenCalled()
  })

  it("maydonlar ro'yxati yuklanmasa \"aniqlanmagan\" demaydi va qayta yuklaydi", async () => {
    const definitions = responses["/api/custom-fields/definitions"]
    responses["/api/custom-fields/definitions"] = () => Response.json({}, { status: 500 })
    renderModal({ view: true })
    expect((await screen.findByRole("alert")).textContent).toContain("Maxsus maydonlarni yuklashda xatolik")
    expect(screen.queryByText(/aniqlanmagan/)).toBeNull()

    responses["/api/custom-fields/definitions"] = definitions
    fireEvent.click(screen.getByRole("button", { name: "Qayta urinish" }))
    expect(await input()).toBeTruthy()
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("kirill klaviaturasida Ctrl+S saqlaydi, Escape esa faqat tahrirni bekor qiladi", async () => {
    renderModal({ view: true, edit: true, edit_all: true })
    fireEvent.click(await screen.findByRole("button", { name: "Tahrirlash" }))
    fireEvent.change(screen.getByLabelText("Bitim nomi"), { target: { value: "Yangi nom" } })
    fireEvent.keyDown(screen.getByLabelText("Bitim nomi"), { key: "Escape" })
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole("button", { name: "Tahrirlash" }))
    fireEvent.change(screen.getByLabelText("Bitim nomi"), { target: { value: "Yangi nom" } })
    fireEvent.keyDown(window, { key: "ы", code: "KeyS", ctrlKey: true })
    // Tugma bosib turilganda takrorlanadigan hodisa ikkinchi so'rov yubormaydi
    fireEvent.keyDown(window, { key: "ы", code: "KeyS", ctrlKey: true, repeat: true })
    await waitFor(() => expect(mocks.fetchWithCsrf).toHaveBeenCalledOnce())
    expect(JSON.parse(mocks.fetchWithCsrf.mock.calls[0][1].body)).toMatchObject({ title: "Yangi nom" })
  })

  it("ochiq ro'yxatda Escape faqat ro'yxatni yopadi, tahrir saqlanib qoladi", async () => {
    Element.prototype.scrollIntoView = vi.fn()
    renderModal({ view: true, edit: true, edit_all: true })
    fireEvent.click(await screen.findByRole("button", { name: "Tahrirlash" }))
    fireEvent.change(screen.getByLabelText("Bitim nomi"), { target: { value: "Yangi nom" } })
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Bosqich" }), { key: "ArrowDown" })
    fireEvent.keyDown(await screen.findByRole("option", { name: "Yangi" }), { key: "Escape" })

    await waitFor(() => expect(screen.queryByRole("option")).toBeNull())
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByLabelText<HTMLInputElement>("Bitim nomi").value).toBe("Yangi nom")
  })

  it("xodim tanlash ro'yxati ochiq bo'lsa Escape oynani yopmaydi", async () => {
    responses["/api/settings/workspace/members"] = () => Response.json({ members: [] })
    render(
      <Dialog open onOpenChange={(open) => !open && onClose()}>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>Bitim</DialogTitle>
          <MemberPicker value={null} onChange={vi.fn()} />
        </DialogContent>
      </Dialog>
    )
    const picker = screen.getByPlaceholderText("Xodimni tanlang")
    fireEvent.focus(picker)
    expect(await screen.findByText("Xodim topilmadi")).toBeTruthy()

    fireEvent.keyDown(picker, { key: "Escape" })
    expect(screen.queryByText("Xodim topilmadi")).toBeNull()
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.keyDown(picker, { key: "Escape" })
    expect(onClose).toHaveBeenCalledOnce()
  })
})
