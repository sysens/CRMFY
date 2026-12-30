import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const db = vi.hoisted(() => ({
  contact: { count: vi.fn() },
  application: { count: vi.fn(), findMany: vi.fn(async () => []), groupBy: vi.fn() },
  university: { findMany: vi.fn() },
}))

vi.mock("@/lib/server/api-handler", () => ({
  withAuth: (handler: (req: NextRequest, context: unknown) => Promise<Response>) => (req: NextRequest) =>
    handler(req, { user: { isAdmin: false }, workspace: { id: "ws-1" }, membership: { role: "admin" } }),
}))
vi.mock("@/lib/server/db", () => ({ prisma: db }))

import { GET } from "@/app/api/admin/students/route"
import { resolveCountry } from "@/lib/shared/countries"

type CountArgs = { where: { contact?: { deletedAt: null }; visaApplication?: { status: string }; status?: unknown } }

describe("GET /api/admin/students", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    db.contact.count.mockResolvedValue(2)
    db.application.count.mockImplementation(async ({ where }: CountArgs) => {
      if (where.contact?.deletedAt !== null) throw new Error("trashed contacts must not be counted")
      if (where.visaApplication) return where.visaApplication.status === "APPROVED" ? 1 : 0
      return where.status ? 0 : 5
    })
    db.application.groupBy.mockImplementation(async ({ by }: { by: string[] }) =>
      by[0] === "status"
        ? []
        : [
            { universityId: "u-1", _count: { _all: 3 } },
            { universityId: "u-2", _count: { _all: 1 } },
            { universityId: "u-3", _count: { _all: 1 } },
          ]
    )
    db.university.findMany.mockResolvedValue([
      { id: "u-1", name: "A", country: "Turkey" },
      { id: "u-2", name: "B", country: "Germany" },
      { id: "u-3", name: "C", country: "Türkiye" },
    ])
  })

  it("separates people from applications, reads visas from the visa process and merges country spellings", async () => {
    const response = await (GET as unknown as (req: NextRequest) => Promise<Response>)(
      new NextRequest("http://localhost/api/admin/students")
    )
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body.stats).toMatchObject({ students: 2, total: 5, visaIssued: 1 })
    expect(body.countryBreakdown).toEqual([
      { country: "Turkiya", count: 4 },
      { country: "Germaniya", count: 1 },
    ])
  })

  it("resolves known spellings and keeps an unknown country as written", () => {
    expect(resolveCountry(" O‘zbekiston ").name).toBe("O'zbekiston")
    expect(resolveCountry("U.S.A.").name).toBe("AQSh")
    expect(resolveCountry("Polsha")).toEqual({ name: "Polsha", flag: "🌐" })
  })
})
