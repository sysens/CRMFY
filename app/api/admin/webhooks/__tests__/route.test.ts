import { beforeEach, describe, expect, it, vi } from "vitest"
import type { Prisma } from "@prisma/client"
import { NextRequest } from "next/server"

const { prisma } = vi.hoisted(() => ({
  prisma: {
    webhookLog: { count: vi.fn(), findMany: vi.fn() },
    webformSubmission: { findMany: vi.fn() },
    $queryRaw: vi.fn(),
  },
}))

vi.mock("@/lib/server/db", () => ({ prisma }))
vi.mock("@/lib/server/permissions", () => ({ hasPermissionForAuth: vi.fn(async () => true) }))
vi.mock("@/lib/server/api-handler", () => ({
  withAuth: (handler: (req: NextRequest, auth: unknown) => Promise<Response>) => (req: NextRequest) =>
    handler(req, { user: { id: "user-1" }, workspace: { id: "ws-1" } }),
}))

type FindManyArgs = { select?: unknown; take?: number; where: { id?: { in: string[] } } }

// Juft daqiqalar — chat webhook'lari, toq daqiqalar — forma arizalari (eng yangisi birinchi)
const at = (minutesAgo: number) => new Date(Date.UTC(2026, 0, 2) - minutesAgo * 60_000)
const logRows = Array.from({ length: 20 }, (_, i) => ({
  id: `log-${i}`,
  workspaceId: "ws-1",
  provider: "telegram",
  externalEventId: `event-${i}`,
  status: "processed",
  deduped: false,
  message: null,
  metadata: null,
  createdAt: at(i * 2),
}))
const formRows = Array.from({ length: 20 }, (_, i) => ({
  id: `form-${i}`,
  workspaceId: "ws-1",
  webformId: "webform-1",
  payloadJson: { name: `Ali ${i}` },
  createdAt: at(i * 2 + 1),
}))

async function getLogs(search: string) {
  const { GET } = await import("@/app/api/admin/webhooks/route")
  const response = await GET(new NextRequest(`http://localhost:3000/api/admin/webhooks${search}`))
  return (await response.json()) as { logs: Array<{ id: string }>; total: number }
}

describe("GET /api/admin/webhooks", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    prisma.webhookLog.count.mockResolvedValue(logRows.length)
    prisma.webhookLog.findMany.mockImplementation(async (args: FindManyArgs) =>
      args.select
        ? logRows.slice(0, args.take).map(({ id, createdAt }) => ({ id, createdAt }))
        : logRows.filter((row) => args.where.id?.in.includes(row.id))
    )
    prisma.webformSubmission.findMany.mockImplementation(async (args: FindManyArgs) =>
      formRows.filter((row) => args.where.id?.in.includes(row.id))
    )
    prisma.$queryRaw.mockImplementation(async (sql: Prisma.Sql) => {
      if (sql.sql.includes("COUNT(*)")) return [{ count: formRows.length }]
      const take = sql.values[sql.values.length - 1] as number
      return formRows.slice(0, take).map(({ id, createdAt }) => ({ id, createdAt }))
    })
  })

  it("pages through both sources without losing or repeating rows", async () => {
    const first = await getLogs("?limit=20&offset=0")
    const second = await getLogs("?limit=20&offset=20")

    expect(first.total).toBe(40)
    expect(first.logs.slice(0, 3).map((log) => log.id)).toEqual(["log-0", "webform:form-0", "log-1"])
    expect(second.logs).toHaveLength(20)
    expect(new Set([...first.logs, ...second.logs].map((log) => log.id)).size).toBe(40)
  })

  it("maps the status filter to the values the channels really write", async () => {
    await getLogs("?status=processed")
    expect(prisma.webhookLog.count).toHaveBeenLastCalledWith({
      where: { workspaceId: "ws-1", status: { in: ["processed", "received", "deduped"] } },
    })
    expect(prisma.$queryRaw).toHaveBeenCalled()

    prisma.$queryRaw.mockClear()
    await getLogs("?status=failed")
    expect(prisma.webhookLog.count).toHaveBeenLastCalledWith({
      where: { workspaceId: "ws-1", status: { in: ["failed", "error"] } },
    })
    expect(prisma.$queryRaw).not.toHaveBeenCalled()
  })

  it("searches the submitted form values, always inside the workspace", async () => {
    await getLogs("?provider=form&q=Ali%25")

    const sql = prisma.$queryRaw.mock.calls[0][0] as Prisma.Sql
    expect(sql.sql).toContain("jsonb_each_text")
    expect(sql.sql).not.toContain("Ali%")
    // Yashirin maydonlar (captcha tokeni, parol...) qidiruvdan chiqarib tashlanadi
    expect(sql.values).toEqual(["ws-1", "Ali%", "Ali%", expect.stringMatching(/token.*secret/), "Ali%"])
    expect(prisma.webhookLog.findMany).not.toHaveBeenCalled()
  })
})
