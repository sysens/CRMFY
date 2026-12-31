import { afterEach, beforeEach, expect, it, vi } from "vitest"

const { toastError } = vi.hoisted(() => ({ toastError: vi.fn() }))
vi.mock("sonner", () => ({ toast: { error: toastError } }))

import { downloadFile, printFile } from "@/lib/client/file-actions"

const respondWith = (type: string) =>
  vi.stubGlobal("fetch", vi.fn(async () => new Response("data", { headers: { "Content-Type": type } })))

beforeEach(() => {
  vi.clearAllMocks()
  document.body.innerHTML = ""
  URL.createObjectURL = vi.fn(() => "blob:http://localhost/file")
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(window, "open").mockReturnValue(null)
})
afterEach(() => vi.unstubAllGlobals())

it("prints an image from this site inside a hidden frame", async () => {
  respondWith("image/png")
  await printFile("/api/media/storage?key=a.png", "<b>Pasport</b>")

  const frame = document.querySelector("iframe")!
  await vi.waitFor(() => expect(frame.contentDocument?.querySelector("img")).toBeTruthy())
  const print = vi.fn()
  Object.assign(frame.contentWindow!, { print, focus: vi.fn() })
  frame.contentDocument!.querySelector("img")!.dispatchEvent(new Event("load"))

  expect(print).toHaveBeenCalledOnce()
  expect(frame.contentDocument!.title).toBe("<b>Pasport</b>")
  expect(window.open).not.toHaveBeenCalled()
})

it.each(["https://cdn.example.com/uploads/ws1/abc/pasport.pdf", "uploads/ws1/abc/pasport.pdf"])(
  "prints the uploaded file %s through this site instead of opening the storage domain",
  async (url) => {
    respondWith("application/pdf")
    await printFile(url)

    expect(fetch).toHaveBeenCalledWith(
      `${window.location.origin}/api/media/storage?key=uploads%2Fws1%2Fabc%2Fpasport.pdf`,
      { credentials: "include" }
    )
    expect(document.querySelector("iframe")?.src).toBe("blob:http://localhost/file")
    expect(window.open).not.toHaveBeenCalled()
  }
)

it("downloads an uploaded file from this site and opens another site's file in a new tab", () => {
  const clicked: HTMLAnchorElement[] = []
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push(this)
  })
  downloadFile("https://cdn.example.com/uploads/ws1/abc/pasport.pdf", "Pasport.pdf")
  downloadFile("/uploads/ws1/abc/pasport.pdf")
  downloadFile("https://files.example.com/a.pdf")

  const own = `${window.location.origin}/api/media/storage?key=uploads%2Fws1%2Fabc%2Fpasport.pdf`
  expect(clicked.map((anchor) => [anchor.href, anchor.download, anchor.target])).toEqual([
    [own, "Pasport.pdf", ""],
    [own, "pasport.pdf", ""],
    ["https://files.example.com/a.pdf", "a.pdf", "_blank"],
  ])
})

it("does not run an HTML file and explains what can be printed", async () => {
  respondWith("text/html")
  await printFile("/api/media/storage?key=a.html")

  expect(document.querySelector("iframe")).toBeNull()
  expect(toastError).toHaveBeenCalledOnce()
})

it("opens a file of another site in a new tab and refuses script links", async () => {
  await printFile("https://files.example.com/a.pdf")
  expect(window.open).toHaveBeenCalledWith("https://files.example.com/a.pdf", "_blank", "noopener,noreferrer")

  await printFile("javascript:alert(1)")
  expect(window.open).toHaveBeenCalledOnce()
  expect(toastError).toHaveBeenCalledOnce()
})
