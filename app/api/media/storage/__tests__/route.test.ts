import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const openStoredFile = vi.hoisted(() => vi.fn())

vi.mock("@/lib/server/api-handler", () => ({
  withAuth: (handler: (req: NextRequest, auth: unknown) => Promise<Response>) => (req: NextRequest) =>
    handler(req, { user: { id: "user-1" }, workspace: { id: "ws-1" } }),
}))
vi.mock("@/lib/server/storage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/storage")>()),
  openStoredFile,
}))

import { GET } from "../route"

const request = (key = "uploads/ws-1/a.pdf", headers?: HeadersInit) =>
  GET(new NextRequest(`http://localhost:3000/api/media/storage?key=${encodeURIComponent(key)}`, { headers }))
const stored = (file: object) => openStoredFile.mockResolvedValue({ body: new Blob(["data"]).stream(), ...file })

describe("GET /api/media/storage", () => {
  beforeEach(() => vi.clearAllMocks())

  it("answers 404 with a clear text when the file is no longer in storage", async () => {
    openStoredFile.mockRejectedValue(Object.assign(new Error("The specified key does not exist."), { name: "NoSuchKey" }))

    const response = await request()

    expect(response.status).toBe(404)
    expect((await response.json()).error).toContain("Fayl topilmadi")
  })

  it("does not call a storage outage a missing file", async () => {
    openStoredFile.mockRejectedValue(new Error("connect ETIMEDOUT"))

    await expect(request()).rejects.toThrow("ETIMEDOUT")
  })

  it("streams the part of a voice message the player asks for", async () => {
    stored({ contentType: "audio/ogg", contentLength: 4, contentRange: "bytes 0-3/100" })

    const response = await request("ws-1/telegram/document_1", { Range: "bytes=0-3" })

    expect(openStoredFile).toHaveBeenCalledWith("ws-1/telegram/document_1", "bytes=0-3")
    expect(response.status).toBe(206)
    expect(Object.fromEntries(response.headers)).toMatchObject({
      "accept-ranges": "bytes", "content-length": "4", "content-range": "bytes 0-3/100", "content-type": "audio/ogg",
    })
    expect(await response.text()).toBe("data")
  })

  it("answers 416 when the asked part is outside the file", async () => {
    openStoredFile.mockRejectedValue(Object.assign(new Error("not satisfiable"), { name: "InvalidRange" }))

    expect((await request(undefined, { Range: "bytes=900-" })).status).toBe(416)
  })

  it.each(["text/html", "image/svg+xml", undefined])("never shows a stored %s as a page of this site", async (contentType) => {
    stored({ contentType })

    const response = await request("ws-1/telegram/document_1_a.html")

    expect(response.headers.get("content-type")).toBe("application/octet-stream")
    expect(response.headers.get("x-content-type-options")).toBe("nosniff")
    expect(response.headers.get("content-disposition")).toContain('filename="document_1_a.html"')
  })

  it("refuses another company's file", async () => {
    expect((await request("ws-2/telegram/avatars/profile_1.jpg")).status).toBe(403)
    expect(openStoredFile).not.toHaveBeenCalled()
  })
})
