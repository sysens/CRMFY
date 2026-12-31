import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom"

import LeadSourcesSettings from "@/components/settings/LeadSourcesSettings"

const mocks = vi.hoisted(() => ({ request: vi.fn(), confirmAsync: vi.fn() }))
vi.mock("@/lib/client/api", () => ({ api: { request: mocks.request } }))
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirmDialog: () => ({ confirmAsync: mocks.confirmAsync }) }))

const row = (name: string) => screen.getByDisplayValue(name).closest("tr") as HTMLElement

describe("LeadSourcesSettings", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.request.mockResolvedValue({})
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          sources: [
            { id: "a", name: "Sayt", slug: "sayt", active: true },
            { id: "b", name: "Tavsiya", slug: "tavsiya", active: true },
          ],
        })
      )
    )
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it("bitta qatorni saqlash boshqa qatordagi saqlanmagan o'zgarishni yo'qotmaydi", async () => {
    render(<LeadSourcesSettings />)
    fireEvent.change(await screen.findByDisplayValue("Sayt"), { target: { value: "Veb-sayt" } })
    fireEvent.change(screen.getByDisplayValue("Tavsiya"), { target: { value: "Do'st tavsiyasi" } })
    fireEvent.click(within(row("Veb-sayt")).getByRole("button", { name: "Saqlash" }))

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
    expect(mocks.request).toHaveBeenCalledWith(
      "/api/lead-sources/a",
      expect.objectContaining({ body: JSON.stringify({ name: "Veb-sayt" }) })
    )
    expect(screen.getByDisplayValue("Do'st tavsiyasi")).toBeInTheDocument()
  })

  it("slugni serverga qoldiradi — kirillcha nom ham yuboriladi", async () => {
    render(<LeadSourcesSettings />)
    fireEvent.change(await screen.findByLabelText("Nomi"), { target: { value: "Реклама 1" } })
    fireEvent.click(screen.getByRole("button", { name: "Manba qo'shish" }))

    await waitFor(() => expect(mocks.request).toHaveBeenCalled())
    expect(JSON.parse(mocks.request.mock.calls[0][1].body)).toEqual({ name: "Реклама 1", active: true })
  })

  it("nomsiz manba qo'shilmaydi va sababi aytiladi", async () => {
    render(<LeadSourcesSettings />)
    await screen.findByDisplayValue("Sayt")
    fireEvent.click(screen.getByRole("button", { name: "Manba qo'shish" }))

    expect(screen.getByRole("alert")).toHaveTextContent("Manba nomini kiriting")
    expect(mocks.request).not.toHaveBeenCalled()
  })

  it("faqat ko'rish huquqida manbalarni o'zgartirib bo'lmaydi", async () => {
    render(<LeadSourcesSettings canEdit={false} />)
    expect(await screen.findByLabelText("Sayt: nomi")).toBeDisabled()
    expect(screen.getByRole("checkbox", { name: "Sayt: faol" })).toBeDisabled()

    expect(screen.queryByRole("button", { name: "Manba qo'shish" })).toBeNull()
    expect(within(row("Sayt")).getByRole("button", { name: "Saqlash" })).toBeDisabled()
    expect(within(row("Sayt")).getByRole("button", { name: "O'chirish" })).toBeDisabled()
  })

  it("tasdiqlanmasa manbani o'chirmaydi", async () => {
    render(<LeadSourcesSettings />)
    await screen.findByDisplayValue("Sayt")

    mocks.confirmAsync.mockResolvedValueOnce(false)
    fireEvent.click(within(row("Sayt")).getByRole("button", { name: "O'chirish" }))
    await waitFor(() => expect(mocks.confirmAsync).toHaveBeenCalledTimes(1))
    expect(mocks.request).not.toHaveBeenCalled()

    mocks.confirmAsync.mockResolvedValueOnce(true)
    fireEvent.click(within(row("Sayt")).getByRole("button", { name: "O'chirish" }))
    await waitFor(() => expect(mocks.request).toHaveBeenCalledWith("/api/lead-sources/a", { method: "DELETE" }))
  })
})
