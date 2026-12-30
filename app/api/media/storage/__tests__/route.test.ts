import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const downloadFile = vi.hoisted(() => vi.fn())

vi.mock("@/lib/server/api-handler", () => ({
  withAuth: (handler: (req: NextRequest, auth: unknown) => Promise<Response>) => (req: NextRequest) =>
    handler(req, { user: { id: "user-1" }, workspace: { id: "ws-1" } }),
}))
vi.mock("@/lib/server/storage", () => ({
  canReadStorageKey: () => true,
  downloadFile,
  resolveStoredObjectKey: (key: string) => key,
}))

import { GET } from "../route"

const request = () => GET(new NextRequest("http://localhost:3000/api/media/storage?key=uploads/ws-1/a.pdf"))

describe("GET /api/media/storage", () => {
  beforeEach(() => vi.clearAllMocks())

  it("answers 404 with a clear text when the file is no longer in storage", async () => {
    downloadFile.mockRejectedValue(Object.assign(new Error("The specified key does not exist."), { name: "NoSuchKey" }))

    const response = await request()

    expect(response.status).toBe(404)
    expect((await response.json()).error).toContain("Fayl topilmadi")
  })

  it("does not call a storage outage a missing file", async () => {
    downloadFile.mockRejectedValue(new Error("connect ETIMEDOUT"))

    await expect(request()).rejects.toThrow("ETIMEDOUT")
  })
})
