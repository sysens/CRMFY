import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom"

const mocks = vi.hoisted(() => ({
  upload: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}))

vi.mock("sonner", () => ({ toast: mocks.toast }))
vi.mock("@/lib/client/api", () => ({ api: { upload: { file: mocks.upload } } }))

import { UniversityLogoUploadField } from "@/components/universities/UniversityLogoUploadField"
import { UniversityPdfUploadField } from "@/components/universities/UniversityPdfUploadField"
import { MAX_UPLOAD_FILE_SIZE_BYTES } from "@/lib/shared/upload-policy"

function pick(label: string, file: File) {
  fireEvent.change(screen.getByLabelText(label), { target: { files: [file] } })
}

describe("university upload fields", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })
  afterEach(cleanup)

  it("shows the reason the server gave for a rejected brochure", async () => {
    mocks.upload.mockRejectedValue(new Error("Juda ko'p fayl yuklandi"))
    render(<UniversityPdfUploadField id="pdf" value={null} onChange={vi.fn()} />)

    pick("Universitet PDF fayli", new File(["x"], "prospekt.pdf", { type: "application/pdf" }))

    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith("Juda ko'p fayl yuklandi"))
  })

  it("does not upload a brochure over the size limit", () => {
    render(<UniversityPdfUploadField id="pdf" value={null} onChange={vi.fn()} />)
    const file = new File(["x"], "katta.pdf", { type: "application/pdf" })
    Object.defineProperty(file, "size", { value: MAX_UPLOAD_FILE_SIZE_BYTES + 1 })

    pick("Universitet PDF fayli", file)

    expect(mocks.toast.error).toHaveBeenCalledWith(expect.stringContaining("10 MB"))
    expect(mocks.upload).not.toHaveBeenCalled()
  })

  it("offers and accepts only the logo formats the server stores", () => {
    render(<UniversityLogoUploadField id="logo" value="" onChange={vi.fn()} />)
    expect(screen.getByLabelText("Universitet logosi")).toHaveAttribute("accept", "image/jpeg,image/png")

    pick("Universitet logosi", new File(["x"], "logo.webp", { type: "image/webp" }))
    pick("Universitet logosi", new File(["x"], "logo.pdf", { type: "application/pdf" }))

    expect(mocks.toast.error.mock.calls).toEqual([
      ["Faqat JPG yoki PNG rasm yuklash mumkin"],
      ["Faqat JPG yoki PNG rasm yuklash mumkin"],
    ])
    expect(mocks.upload).not.toHaveBeenCalled()
  })
})
