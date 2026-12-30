import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const uploadFile = vi.hoisted(() => vi.fn())

vi.mock("@/lib/server/api-handler", () => ({
  withAuth: (handler: (req: NextRequest, auth: unknown) => Promise<Response>) => (req: NextRequest) =>
    handler(req, { user: { id: "user-1" }, workspace: { id: "ws-1" } }),
}))
vi.mock("@/lib/server/rate-limit", () => ({ getIP: () => "127.0.0.1", rateLimit: async () => ({ isAllowed: true }) }))
vi.mock("@/lib/server/scanner", () => ({ scanFile: async () => ({ safe: true }) }))
vi.mock("@/lib/server/storage", () => ({ generateUnguessableStorageSegment: () => "random", uploadFile }))
vi.mock("@/lib/server/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { MAX_UPLOAD_FILE_SIZE_BYTES } from "@/lib/shared/upload-policy"
import { POST } from "../route"

const URL = "http://localhost:3000/api/upload"

describe("POST /api/upload", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    uploadFile.mockResolvedValue("https://cdn.test/a.pdf")
  })

  it("names the size limit when the request is too large to be read as a form", async () => {
    const response = await POST(
      new NextRequest(URL, {
        method: "POST",
        headers: { "content-type": "multipart/form-data; boundary=x", "content-length": String(20 * 1024 * 1024) },
        body: "--x\r\ncut",
      })
    )

    expect(response.status).toBe(400)
    expect((await response.json()).error).toContain("10MB")
  })

  it("accepts a file of exactly 10 MB together with the form around it", async () => {
    const form = new FormData()
    form.set("file", new File([new Uint8Array(MAX_UPLOAD_FILE_SIZE_BYTES)], "a.pdf", { type: "application/pdf" }))
    const encoded = new Request(URL, { method: "POST", body: form })
    const body = await encoded.arrayBuffer()

    const response = await POST(
      new NextRequest(URL, {
        method: "POST",
        headers: {
          "content-type": encoded.headers.get("content-type") ?? "",
          "content-length": String(body.byteLength),
        },
        body,
      })
    )

    expect(response.status).toBe(200)
    expect(uploadFile).toHaveBeenCalledOnce()
  })
})
