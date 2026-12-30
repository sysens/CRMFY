import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import "@testing-library/jest-dom"

vi.mock("@/lib/client/fetch-with-csrf", () => ({ fetchWithCsrf: vi.fn() }))

import { RandevuPdfUpload } from "@/components/shared/RandevuPdfUpload"
import { useFileUpload } from "@/hooks/use-file-upload"

const image = (name: string) => new File(["x"], name, { type: "image/png" })

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => "blob:preview")
  URL.revokeObjectURL = vi.fn()
})
afterEach(cleanup)

it("skips only the duplicate file, names it, and adds the rest of the batch", () => {
  const { result } = renderHook(() => useFileUpload({ multiple: true, maxFiles: 10, accept: "image/png" }))
  act(() => result.current[1].addFiles([image("a.png")]))
  act(() => result.current[1].addFiles([image("a.png"), image("b.png"), image("c.png")]))

  const [state] = result.current
  expect(state.files.map(({ file }) => file.name)).toEqual(["a.png", "b.png", "c.png"])
  expect(state.errors).toEqual([`"a.png" allaqachon ro'yxatda bor, o'tkazib yuborildi.`])
})

it("does not offer to check the previous PDF after a wrong file is picked", () => {
  const { container } = render(<RandevuPdfUpload />)
  const input = container.querySelector('input[type="file"]')!

  fireEvent.change(input, { target: { files: [new File(["x"], "randevu.pdf", { type: "application/pdf" })] } })
  expect(screen.getByRole("button", { name: "PDF'ni o'qish" })).toBeInTheDocument()

  fireEvent.change(input, { target: { files: [image("rasm.png")] } })
  expect(screen.queryByRole("button", { name: "PDF'ni o'qish" })).not.toBeInTheDocument()
  expect(screen.getByText('"rasm.png" fayl turi mos emas.')).toBeInTheDocument()
})
