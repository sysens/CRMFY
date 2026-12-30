import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({ granted: new Set<string>(), extract: vi.fn(), checkStatus: vi.fn() }))

vi.mock("@/lib/server/api-handler", () => ({
  withAuth: (handler: (req: NextRequest, auth: unknown) => Promise<Response>) => (req: NextRequest) =>
    handler(req, { user: { id: "user-1" }, workspace: { id: "ws-1" } }),
}))
vi.mock("@/lib/server/permissions", () => ({
  hasAnyResourceActionForAuth: async (_auth: unknown, checks: { resource: string; action: string }[]) =>
    checks.some(({ resource, action }) => mocks.granted.has(`${resource}:${action}`)),
}))
vi.mock("@/lib/server/rate-limit", () => ({ getIP: () => "127.0.0.1", rateLimit: async () => ({ isAllowed: true }) }))
vi.mock("@/lib/server/scanner", () => ({ scanFile: async () => ({ safe: true }) }))
vi.mock("@/lib/server/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/services/pdf/pdf-parser.service", () => ({ PDFParserService: class {} }))
vi.mock("@/lib/services/randevu/randevu.service", () => ({ RandevuService: class {}, formatRandevuPhone: vi.fn() }))
vi.mock("@/lib/server/repositories/randevu.repository", () => ({ RandevuRepository: class {} }))
vi.mock("@/lib/server/di/container", () => ({
  container: {
    resolve: () => ({
      extractTurkeyApplicationData: mocks.extract,
      validateTurkeyApplicationData: () => ({ isValid: true, errors: [] }),
      checkStatus: mocks.checkStatus,
      create: vi.fn(),
    }),
  },
}))

import { POST as check } from "../check/route"
import { POST as checkPdf } from "../check-pdf/route"
import { POST as parsePdf } from "../parse-pdf/route"
import { RANDEVU_MESSAGES } from "@/lib/services/randevu/constants"

const URL = "http://localhost:3000/api/randevu"
const pdfRequest = () => {
  const form = new FormData()
  form.set("file", new File(["%PDF-1.4"], "a.pdf", { type: "application/pdf" }))
  form.set("checkType", "email")
  return new NextRequest(URL, { method: "POST", body: form })
}
const checkRequest = () =>
  new NextRequest(URL, {
    method: "POST",
    body: JSON.stringify({ registrationNumber: "1", documentNumber: "2", email: "a@example.com", checkType: "email" }),
  })

describe("randevu routes", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.granted = new Set(["applications:view"])
    mocks.extract.mockResolvedValue({ registrationNumber: "1", documentNumber: "2", email: "a@example.com" })
    mocks.checkStatus.mockResolvedValue({ success: true, attempts: 1 })
  })

  const routes = [
    { name: "check", post: check, request: checkRequest },
    { name: "check-pdf", post: checkPdf, request: pdfRequest },
    { name: "parse-pdf", post: parsePdf, request: pdfRequest },
  ]

  it.each(routes)("$name is closed to members without rights to applications and contacts", async ({ post, request }) => {
    mocks.granted = new Set(["contacts:view"])

    expect((await post(request())).status).toBe(403)
    expect(mocks.extract).not.toHaveBeenCalled()
    expect(mocks.checkStatus).not.toHaveBeenCalled()
  })

  it.each(["applications:view", "contacts:create", "contacts:edit"])("parse-pdf works with %s", async (permission) => {
    mocks.granted = new Set([permission])

    expect((await parsePdf(pdfRequest())).status).toBe(200)
  })

  it.each(routes.slice(1))("$name explains a damaged PDF without technical text", async ({ post }) => {
    mocks.extract.mockRejectedValue(new Error("Error: Invalid XRef stream"))

    const response = await post(pdfRequest())

    expect(response.status).toBe(400)
    expect((await response.json()).error).toBe(RANDEVU_MESSAGES.UNREADABLE_PDF)
  })

  it.each(routes.slice(1))("$name names the size limit when the request is too large to be read", async ({ post }) => {
    const response = await post(
      new NextRequest(URL, {
        method: "POST",
        headers: { "content-type": "multipart/form-data; boundary=x", "content-length": String(20 * 1024 * 1024) },
        body: "--x\r\ncut",
      })
    )

    expect(response.status).toBe(400)
    expect((await response.json()).error).toBe(RANDEVU_MESSAGES.FILE_TOO_LARGE)
  })

  it("check does not show the text of an unexpected error", async () => {
    mocks.checkStatus.mockRejectedValue(new Error("internal detail"))

    const response = await check(checkRequest())

    expect(response.status).toBe(500)
    expect((await response.json()).error).toBe(RANDEVU_MESSAGES.CHECK_FAILED)
  })
})
