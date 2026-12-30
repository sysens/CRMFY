import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const { prisma } = vi.hoisted(() => ({
  prisma: {
    contact: { count: vi.fn() },
    application: { count: vi.fn(), findMany: vi.fn(), groupBy: vi.fn() },
    university: { findMany: vi.fn() },
  },
}))

vi.mock("@/lib/server/db", () => ({ prisma }))
vi.mock("@/lib/server/api-handler", () => ({
  withAuth: (handler: (req: NextRequest, auth: unknown) => Promise<Response>) => (req: NextRequest) =>
    handler(req, { user: { id: "user-1", isAdmin: false }, workspace: { id: "ws-1" }, membership: { role: "admin" } }),
}))

async function getStudents(search = "") {
  const { GET } = await import("@/app/api/admin/students/route")
  const response = await GET(new NextRequest(`http://localhost:3000/api/admin/students${search}`))
  expect(response.status).toBe(200)
  return response.json()
}

describe("GET /api/admin/students", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    prisma.contact.count.mockResolvedValue(1)
    prisma.application.count.mockResolvedValue(3)
    prisma.application.findMany.mockResolvedValue([])
    prisma.application.groupBy.mockResolvedValue([])
    prisma.university.findMany.mockResolvedValue([])
  })

  it("counts students as contacts and never includes contacts from the trash", async () => {
    const data = await getStudents("?ownerId=user-2")

    expect(data.stats).toMatchObject({ students: 1, total: 3 })
    expect(prisma.contact.count).toHaveBeenCalledWith({
      where: { workspaceId: "ws-1", deletedAt: null, applications: { some: {} } },
    })
    expect(prisma.application.findMany.mock.calls[0][0].where.contact).toEqual({ deletedAt: null, ownerId: "user-2" })
    for (const [args] of [...prisma.application.count.mock.calls, ...prisma.application.groupBy.mock.calls]) {
      expect(args.where.contact).toMatchObject({ deletedAt: null })
    }
  })

  it("finds a student by a phone typed with spaces and still skips the trash", async () => {
    await getStudents(`?q=${encodeURIComponent("+998 90 222-00-05")}`)

    const { contact } = prisma.application.findMany.mock.calls[0][0].where
    expect(contact.deletedAt).toBeNull()
    expect(contact.OR).toContainEqual({ phone: { contains: "998902220005" } })
  })

  it("sums every university of a country, not only the largest ones", async () => {
    const turkish = Array.from({ length: 10 }, (_, i) => ({ id: `tr-${i}`, name: `TR ${i}`, country: "TR" }))
    prisma.university.findMany.mockResolvedValue([{ id: "kr-0", name: "KR", country: "KR" }, ...turkish])
    prisma.application.groupBy.mockImplementation(async ({ by, take }: { by: string[]; take?: number }) =>
      by[0] === "universityId"
        ? [
            { universityId: "kr-0", _count: { _all: 20 } },
            ...turkish.map((university) => ({ universityId: university.id, _count: { _all: 5 } })),
          ].slice(0, take)
        : []
    )

    const data = await getStudents()

    expect(data.countryBreakdown.map((row: { count: number }) => row.count)).toEqual([50, 20])
  })
})
