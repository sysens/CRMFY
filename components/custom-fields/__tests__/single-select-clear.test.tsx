import { useState } from "react"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import { CustomFieldInput } from "@/components/deals/components/CustomFieldInput"
import type { CustomFieldFormValue } from "@/lib/client/custom-fields"
import { CustomFieldValueInput } from "../CustomFieldValueInput"

const onChange = vi.fn()

/** Ikkala maydon komponenti ham bir xil ishlashi kerak: bitim oynasi/formasi va lid/universitet formalari */
function Field({ variant, required }: { variant: "deal" | "shared"; required: boolean }) {
  const [value, setValue] = useState<CustomFieldFormValue>("Toshkent")
  const field = { id: "city", label: "Shahar", type: "single_select" as const, optionsJson: ["Toshkent", "Buxoro"], required }
  const handleChange = (next: CustomFieldFormValue) => {
    onChange(next)
    setValue(next)
  }
  return variant === "deal" ? (
    <CustomFieldInput field={field} value={value} disabled={false} onChange={handleChange} />
  ) : (
    <CustomFieldValueInput field={field} value={value} onChange={handleChange} />
  )
}

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn()
})

afterEach(() => {
  cleanup()
  onChange.mockClear()
})

it("bitimdagi fayl faqat tasdiqdan keyin o'chadi", async () => {
  const file = { url: "/uploads/ws/a.pdf", text: "pasport.pdf" }
  render(<CustomFieldInput field={{ id: "f", label: "Pasport", type: "file" }} value={file} disabled={false} onChange={onChange} />)
  fireEvent.click(screen.getByRole("button", { name: "Faylni o'chirish" }))
  fireEvent.click(await screen.findByRole("button", { name: "Bekor qilish" }))
  expect(onChange).not.toHaveBeenCalled()

  fireEvent.click(screen.getByRole("button", { name: "Faylni o'chirish" }))
  fireEvent.click(await screen.findByRole("button", { name: "O'chirish" }))
  expect(onChange.mock.calls).toEqual([[null]])
})

describe.each(["deal", "shared"] as const)("bitta tanlovli maydon (%s)", (variant) => {
  it("majburiy bo'lmasa tanlovni bo'shatish mumkin", async () => {
    render(<Field variant={variant} required={false} />)
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "ArrowDown" })
    fireEvent.click(await screen.findByRole("option", { name: "Tanlanmagan" }))
    expect(onChange.mock.calls).toEqual([[null]])
    expect(screen.getByRole("combobox").textContent).toContain("Tanlang")
  })

  it("majburiy bo'lsa bo'sh variantni taklif qilmaydi", async () => {
    render(<Field variant={variant} required />)
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "ArrowDown" })
    expect(await screen.findByRole("option", { name: "Buxoro" })).toBeTruthy()
    expect(screen.queryByRole("option", { name: "Tanlanmagan" })).toBeNull()
  })
})
