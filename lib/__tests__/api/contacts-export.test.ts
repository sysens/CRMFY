import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const { count, findMany } = vi.hoisted(() => ({ count: vi.fn(), findMany: vi.fn() }))

vi.mock("@/lib/server/db", () => ({ prisma: { contact: { count, findMany } } }))
vi.mock("@/lib/server/permissions", () => ({
  checkPermission: vi.fn(async () => ({
    auth: { user: { id: "user-1", name: "Test", email: "t@test.com" }, workspace: { id: "ws-1" } },
  })),
  hasPermissionForAuth: vi.fn(async () => true),
}))
vi.mock("@/lib/server/audit-logger", () => ({ createAuditLog: vi.fn(async () => undefined), AuditAction: { READ: "READ" } }))
vi.mock("@/lib/server/rate-limit", () => ({ checkExportRateLimit: vi.fn(async () => ({ allowed: true, remaining: 9 })) }))
vi.mock("@/lib/server/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }))
vi.mock("@/lib/server/notifications", () => ({ createNotifications: vi.fn() }))
vi.mock("@/lib/server/events", () => ({ emitEvent: vi.fn() }))
vi.mock("@/lib/server/services/analytics/workspace-time-zone", () => ({
  getWorkspaceTimeZone: vi.fn(async () => "Asia/Tashkent"),
}))

import { GET } from "@/app/api/contacts/export/route"

describe("GET /api/contacts/export", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    count.mockResolvedValue(1)
    findMany.mockResolvedValue([
      {
        id: "c1",
        name: "Гулом",
        email: null,
        phone: "+998901234567",
        createdAt: new Date("2026-01-01T20:30:00.000Z"),
        leadSource: { name: "Instagram" },
        owner: { name: "Olim", email: "olim@test.com" },
      },
    ])
  })

  it("writes a UTF-8 file Excel can read, with Uzbek headers and workspace time", async () => {
    const response = await GET(new NextRequest("http://localhost:3000/api/contacts/export"))
    const bytes = new Uint8Array(await response.arrayBuffer())

    expect(response.headers.get("Content-Type")).toBe("text/csv; charset=utf-8")
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])

    const [header, row] = new TextDecoder().decode(bytes).split("\n")
    expect(header).toContain("Ism")
    expect(header).toContain("Telefon")
    expect(row).toContain("Гулом")
    expect(row).toContain("2026-01-02 01:30")
  })

  it("filters with the same search as the contact list", async () => {
    await GET(new NextRequest(`http://localhost:3000/api/contacts/export?q=${encodeURIComponent("+998 90 123")}`))

    expect(count.mock.calls[0][0].where.OR).toContainEqual({ phone: { contains: "99890123" } })
  })
})
