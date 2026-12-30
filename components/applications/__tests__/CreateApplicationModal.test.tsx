import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { toast } from "sonner"
import "@testing-library/jest-dom"

import { CreateApplicationModal } from "@/components/applications/CreateApplicationModal"
import { fetchUniversitiesForPreference, fetchUniversityDetails } from "@/lib/client/entity-preferences"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/client/fetch-with-csrf", () => ({ fetchWithCsrf: vi.fn() }))
vi.mock("@/lib/client/entity-preferences", () => ({
  fetchUniversitiesForPreference: vi.fn(async () => []),
  fetchUniversityDetails: vi.fn(),
}))

describe("CreateApplicationModal", () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it("searches contacts through the applications endpoint and lets one be picked", async () => {
    const fetchMock = vi.fn(async (_url: string) =>
      Response.json({ contacts: [{ id: "c-1", name: "Ali Valiyev", phone: "+998901112233", email: null }] })
    )
    vi.stubGlobal("fetch", fetchMock)

    render(<CreateApplicationModal onClose={vi.fn()} onCreated={vi.fn()} statusOptions={[]} />)
    const input = screen.getByRole("textbox", { name: "Ism, telefon yoki email bo'yicha qidiring" })
    fireEvent.change(input, { target: { value: "Ali" } })
    fireEvent.click(await screen.findByText("Ali Valiyev"))

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(["/api/applications/contacts?q=Ali"])
    expect(input).toHaveValue("Ali Valiyev")
  })

  it("says that the search failed instead of reporting that nobody was found", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Forbidden" }, { status: 403 })))

    render(<CreateApplicationModal onClose={vi.fn()} onCreated={vi.fn()} statusOptions={[]} />)
    fireEvent.change(screen.getByRole("textbox", { name: "Ism, telefon yoki email bo'yicha qidiring" }), {
      target: { value: "Ali" },
    })

    expect(await screen.findByRole("alert")).toHaveTextContent("Qidirib bo'lmadi")
    expect(screen.queryByText("Natija topilmadi")).not.toBeInTheDocument()
  })

  it("shows why the server refused the application", async () => {
    const reason = "Bu talaba uchun ushbu dastur bo'yicha faol ariza allaqachon mavjud"
    vi.mocked(fetchUniversitiesForPreference).mockResolvedValue([{ id: "u-1", name: "Ankara" }, { id: "u-2", name: "Izmir" }])
    vi.mocked(fetchUniversityDetails).mockResolvedValue({
      id: "u-1",
      name: "Ankara",
      faculties: [],
      programs: [{ id: "p-1", name: "Tibbiyot" }],
    })
    vi.mocked(fetchWithCsrf).mockResolvedValue(Response.json({ error: reason }, { status: 409 }))
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ contacts: [{ id: "c-1", name: "Ali Valiyev" }] })))
    const onClose = vi.fn()

    render(<CreateApplicationModal onClose={onClose} onCreated={vi.fn()} statusOptions={[]} />)
    fireEvent.change(screen.getByRole("textbox", { name: "Ism, telefon yoki email bo'yicha qidiring" }), {
      target: { value: "Ali" },
    })
    fireEvent.click(await screen.findByText("Ali Valiyev"))
    // Radix Select forma ichida yashirin <select> chizadi
    const pick = async (value: string) => {
      const option = await waitFor(() => {
        const found = document.querySelector<HTMLOptionElement>(`option[value="${value}"]`)
        expect(found).not.toBeNull()
        return found
      })
      fireEvent.change(option?.closest("select") as HTMLSelectElement, { target: { value } })
    }
    await pick("u-1")
    await pick("p-1")
    // Universitet almashsa, oldingisining dasturi tanlovda qolmaydi
    await pick("u-2")
    fireEvent.click(screen.getByRole("button", { name: "Yaratish" }))
    expect(fetchWithCsrf).not.toHaveBeenCalled()
    await pick("p-1")
    fireEvent.click(screen.getByRole("button", { name: "Yaratish" }))

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(reason))
    expect(onClose).not.toHaveBeenCalled()
  })
})
