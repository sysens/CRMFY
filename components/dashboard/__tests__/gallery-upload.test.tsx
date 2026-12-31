import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { SWRConfig } from "swr"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import "@testing-library/jest-dom"

const { request, uploadFile } = vi.hoisted(() => ({ request: vi.fn(), uploadFile: vi.fn() }))
vi.mock("@/lib/client/api", () => ({ api: { request, upload: { file: uploadFile } } }))
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
// jsdom'da scroll o'lchami yo'q
vi.mock("@/components/dashboard/KineticBackgroundGallery", () => ({ KineticBackgroundGallery: () => null }))

import { toast } from "sonner"
import { DashboardBackgroundGalleryModal } from "@/components/dashboard/DashboardBackgroundGalleryModal"

const image = (name: string) => new File(["x"], name, { type: "image/png" })

function pick(files: File[]) {
  fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files } })
}

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => "blob:preview")
  URL.revokeObjectURL = vi.fn()
  request.mockReset().mockResolvedValue({ user: { dashboardConfig: {} } })
  uploadFile.mockReset().mockResolvedValue({ url: "/uploads/a.png" })
  render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <DashboardBackgroundGalleryModal />
    </SWRConfig>
  )
  fireEvent.click(screen.getByRole("button", { name: "Galereya" }))
})
afterEach(cleanup)

it("moves the keyboard focus into the gallery and closes it with Escape", async () => {
  const dialog = screen.getByRole("dialog", { name: "Ish stoli galereyasi" })
  expect(dialog).toContainElement(document.activeElement as HTMLElement)

  fireEvent.keyDown(document.activeElement!, { key: "Escape" })
  await waitFor(() => expect(dialog).not.toBeInTheDocument())
})

it("uploads the same image when it is picked again after a failed upload", async () => {
  uploadFile.mockRejectedValueOnce(new Error("Tarmoq xatosi"))
  pick([image("a.png")])
  expect(screen.getByAltText("a.png")).toBeInTheDocument()
  await waitFor(() => expect(screen.queryByAltText("a.png")).not.toBeInTheDocument())

  pick([image("a.png")])
  await waitFor(() => expect(uploadFile).toHaveBeenCalledTimes(2))
})

it("waits for the saved gallery, then keeps it and the uploaded images when one image fails", async () => {
  cleanup()
  const saved = { id: "old", name: "old.png", size: 1, type: "image/png", url: "/uploads/old.png", uploadedAt: "" }
  let finishLoading: (value: unknown) => void = () => {}
  request.mockReset().mockResolvedValue({ user: { dashboardConfig: {} } })
  request.mockImplementationOnce(() => new Promise((resolve) => (finishLoading = resolve)))
  render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <DashboardBackgroundGalleryModal />
    </SWRConfig>
  )
  fireEvent.click(screen.getByRole("button", { name: "Galereya" }))
  expect(screen.getByRole("button", { name: "Rasm yuklash" })).toBeDisabled()

  finishLoading({ user: { dashboardConfig: { backgroundGalleryImages: [saved] } } })
  await waitFor(() => expect(screen.getByRole("button", { name: "Rasm yuklash" })).toBeEnabled())

  uploadFile.mockReset().mockResolvedValueOnce({ url: "/uploads/a.png" }).mockRejectedValueOnce(new Error("Limit"))
  pick([image("a.png"), image("b.png")])

  await waitFor(() => expect(request).toHaveBeenCalledWith("/api/me", expect.objectContaining({ method: "PATCH" })))
  const patch = request.mock.calls.find(([, init]) => init?.method === "PATCH")!
  const { dashboardConfig } = JSON.parse(patch[1].body)
  expect(dashboardConfig.backgroundGalleryImages.map((item: { url: string }) => item.url)).toEqual([
    "/uploads/a.png",
    "/uploads/old.png",
  ])
  expect(toast.error).toHaveBeenCalledWith("Yuklanmadi: b.png", { description: "Limit" })
})

it("keeps the message about a skipped file after the rest is uploaded", async () => {
  pick([image("a.png"), new File(["x"], "hujjat.txt", { type: "text/plain" })])

  await waitFor(() => expect(request).toHaveBeenCalledWith("/api/me", expect.objectContaining({ method: "PATCH" })))
  await waitFor(() => expect(screen.getByRole("button", { name: "Rasm yuklash" })).toBeEnabled())
  expect(screen.getByText('"hujjat.txt" fayl turi mos emas.')).toBeInTheDocument()
})
