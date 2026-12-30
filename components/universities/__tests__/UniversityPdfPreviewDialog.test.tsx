import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import "@testing-library/jest-dom"

import { UniversityPdfPreviewDialog } from "@/components/universities/UniversityPdfPreviewDialog"

const university = {
  universityId: "uni-1",
  universityName: "Istanbul University",
  brochurePdfUrl: "https://files.test/brochure.pdf",
  brochurePdfFileName: "brochure.pdf",
  brochurePdfSizeBytes: 1000,
}

describe("UniversityPdfPreviewDialog", () => {
  const revokeObjectURL = vi.fn()

  beforeEach(() => {
    revokeObjectURL.mockReset()
    URL.createObjectURL = vi.fn(() => "blob:preview")
    URL.revokeObjectURL = revokeObjectURL
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it("shows the PDF through a blob URL, because our own pages may not be framed", async () => {
    const fetchMock = vi.fn(async () => new Response("%PDF", { headers: { "Content-Type": "application/pdf" } }))
    vi.stubGlobal("fetch", fetchMock)

    const { unmount } = render(<UniversityPdfPreviewDialog university={university} onOpenChange={vi.fn()} />)

    expect(await screen.findByTitle("Istanbul University PDF preview")).toHaveAttribute("src", "blob:preview")
    expect(fetchMock).toHaveBeenCalledWith("/api/universities/uni-1/brochure?disposition=inline", expect.anything())

    unmount()
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:preview")
  })

  it("shows the server's reason when the file cannot be loaded", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "PDF fayli topilmadi" }, { status: 404 })))

    render(<UniversityPdfPreviewDialog university={university} onOpenChange={vi.fn()} />)

    expect(await screen.findByRole("alert")).toHaveTextContent("PDF fayli topilmadi")
  })
})
