import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({ findFirst: vi.fn(), downloadFile: vi.fn() }))

const auth = { user: { id: "user-1" }, workspace: { id: "ws-1" }, membership: { role: "admin" } }

vi.mock("@/lib/server/api-handler", () => ({
  withAuth: (handler: (req: NextRequest, context: unknown, params: unknown) => Promise<Response>) =>
    (req: NextRequest) => handler(req, auth, { id: "uni-1" }),
}))
vi.mock("@/lib/server/permissions", () => ({ hasResourceActionForAuth: vi.fn(async () => true) }))
vi.mock("@/lib/server/db", () => ({ prisma: { university: { findFirst: mocks.findFirst } } }))
vi.mock("@/lib/server/storage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/storage")>()),
  downloadFile: mocks.downloadFile,
}))

import { GET } from "@/app/api/universities/[id]/brochure/route"

const open = (brochurePdfUrl: string) => {
  mocks.findFirst.mockResolvedValue({ brochurePdfUrl, brochurePdfFileName: "a.pdf" })
  return (GET as unknown as (req: NextRequest) => Promise<Response>)(
    new NextRequest("http://localhost/api/universities/uni-1/brochure")
  )
}

describe("GET /api/universities/[id]/brochure", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.downloadFile.mockResolvedValue(Buffer.from("%PDF-1.4"))
  })

  it("serves a file uploaded in this workspace", async () => {
    const response = await open("https://cdn.example.com/uploads/ws-1/abc/a.pdf")

    expect(response.status).toBe(200)
    expect(mocks.downloadFile).toHaveBeenCalledWith("uploads/ws-1/abc/a.pdf")
  })

  it("does not open another workspace's file through a stored link", async () => {
    const response = await open("https://cdn.example.com/uploads/ws-2/abc/passport.pdf")

    expect(response.status).toBe(404)
    expect(mocks.downloadFile).not.toHaveBeenCalled()
  })
})
