import { render, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { siteFileUrl } from "@/lib/client/file-url"

beforeEach(() => vi.stubEnv("NEXT_PUBLIC_FILES_ORIGIN", "https://cdn.example.com"))
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it.each([
  ["https://cdn.example.com/ws-1/telegram/photo_1.jpg", "/api/media/storage?key=ws-1%2Ftelegram%2Fphoto_1.jpg"],
  ["https://cdn.example.com/ws-1/telegram/document_1_%D0%B0.pdf", "/api/media/storage?key=ws-1%2Ftelegram%2Fdocument_1_%D0%B0.pdf"],
  ["https://cdn.example.com.evil.test/a.jpg", "https://cdn.example.com.evil.test/a.jpg"],
  ["https://files.example.com/uploads/a.jpg", "https://files.example.com/uploads/a.jpg"],
  ["/api/media/storage?key=a", "/api/media/storage?key=a"],
  ["https://cdn.example.com/%", "https://cdn.example.com/%"],
  [null, undefined],
])("turns %s into %s", (url, expected) => expect(siteFileUrl(url)).toBe(expected))

it("leaves addresses alone when no file domain is configured", () => {
  vi.stubEnv("NEXT_PUBLIC_FILES_ORIGIN", "")
  expect(siteFileUrl("https://cdn.example.com/a.jpg")).toBe("https://cdn.example.com/a.jpg")
})

it("loads a profile picture through this site", async () => {
  vi.stubGlobal("Image", class extends EventTarget {
    complete = true
    naturalWidth = 160
    src = ""
  })
  const { container } = render(
    <Avatar>
      <AvatarImage src="https://cdn.example.com/ws-1/telegram/avatars/profile_1.jpg" alt="" />
      <AvatarFallback>AZ</AvatarFallback>
    </Avatar>
  )
  await waitFor(() =>
    expect(container.querySelector("img")?.getAttribute("src")).toBe(
      "/api/media/storage?key=ws-1%2Ftelegram%2Favatars%2Fprofile_1.jpg"
    )
  )
})
