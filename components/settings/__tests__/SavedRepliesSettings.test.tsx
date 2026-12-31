import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom"

import SavedRepliesSettings from "@/components/settings/SavedRepliesSettings"

vi.mock("@/lib/client/fetch-with-csrf", () => ({ fetchWithCsrf: vi.fn() }))
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirmDialog: () => ({ confirmAsync: vi.fn() }) }))

describe("SavedRepliesSettings", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ templates: [{ id: "t-1", name: "Salom", body: "Assalomu alaykum", shortcut: null }] }))
    )
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it("bekor qilingan qoralama qayta ochilganda chiqmaydi", async () => {
    render(<SavedRepliesSettings />)
    fireEvent.click(await screen.findByRole("button", { name: "Tahrirlash" }))
    fireEvent.change(screen.getByDisplayValue("Assalomu alaykum"), { target: { value: "Bekor bo'ladigan matn" } })
    fireEvent.click(screen.getByRole("button", { name: "Bekor qilish" }))

    fireEvent.click(screen.getByRole("button", { name: "Tahrirlash" }))
    expect(screen.getByDisplayValue("Assalomu alaykum")).toBeInTheDocument()
  })

  it("'Tozalash' forma bilan birga eski xatoni ham olib tashlaydi", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Yuklashda xatolik" }, { status: 500 })))
    render(<SavedRepliesSettings />)
    await screen.findByText("Yuklashda xatolik")
    const body = screen.getByLabelText("Matn")
    fireEvent.change(body, { target: { value: "Qoralama" } })

    fireEvent.click(screen.getByRole("button", { name: "Tozalash" }))

    expect(screen.queryByText("Yuklashda xatolik")).toBeNull()
    expect(body).toHaveValue("")
    expect(body).toHaveAttribute("maxlength", "4096")
  })

  it("faqat ko'rish huquqida tugmalar o'chiq", async () => {
    render(<SavedRepliesSettings canCreate={false} canEdit={false} canDelete={false} />)

    expect(await screen.findByRole("button", { name: "Tahrirlash" })).toBeDisabled()
    expect(screen.getByRole("button", { name: "O'chirish" })).toBeDisabled()
    expect(screen.getByRole("button", { name: "Yaratish" })).toBeDisabled()
  })
})
