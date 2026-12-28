import { beforeEach, describe, expect, it, vi } from "vitest"

const workspaceFindUnique = vi.fn()
const workspaceMemberFindMany = vi.fn()
const dealCount = vi.fn()
const dealGroupBy = vi.fn()
const messageCount = vi.fn()
const redisSet = vi.fn()
const redisDel = vi.fn()
const resendSend = vi.fn()

vi.mock("@/lib/server/db", () => ({
  prisma: {
    workspace: { findUnique: workspaceFindUnique },
    workspaceMember: { findMany: workspaceMemberFindMany },
    deal: { count: dealCount, groupBy: dealGroupBy },
    message: { count: messageCount },
  },
}))

vi.mock("@/lib/server/redis", () => ({
  redis: { set: redisSet, del: redisDel },
}))

vi.mock("@/lib/server/email", () => ({
  hasResendConfig: vi.fn(() => true),
}))

vi.mock("resend", () => ({
  Resend: vi.fn().mockImplementation(() => ({ emails: { send: resendSend } })),
}))

vi.mock("@/lib/server/services/analytics/workspace-time-zone", () => ({
  getWorkspaceTimeZone: vi.fn(async () => "Asia/Tashkent"),
  getWorkspaceDefaultCurrency: vi.fn(async () => "USD"),
}))

vi.mock("@/lib/server/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}))

describe("weekly reports", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.RESEND_API_KEY = "test-key"
    process.env.RESEND_FROM = "reports@example.com"
    workspaceFindUnique.mockResolvedValue({ id: "ws-1", name: "Acme" })
    workspaceMemberFindMany.mockResolvedValue([{ user: { email: "admin@example.com", name: "Admin" } }])
    dealCount.mockResolvedValue(4)
    dealGroupBy.mockResolvedValue([
      { currency: "USD", _count: { _all: 2 }, _sum: { valueCents: 50_000 } },
      { currency: "EUR", _count: { _all: 1 }, _sum: { valueCents: 99_999 } },
    ])
    messageCount.mockResolvedValue(10)
    redisSet.mockResolvedValue("OK")
    resendSend.mockResolvedValue({ error: null })
  })

  it("computes the previous full week in the workspace timezone", async () => {
    const { resolvePreviousWeek } = await import("@/lib/server/reports")
    // Payshanba, 2026-10-08 10:00 Tashkent
    const { start, end, weekKey } = resolvePreviousWeek(new Date("2026-10-08T05:00:00.000Z"), "Asia/Tashkent")

    expect(start.toISOString()).toBe("2026-09-27T19:00:00.000Z")
    expect(end.toISOString()).toBe("2026-10-04T19:00:00.000Z")
    expect(weekKey).toBe("2026-09-28")
  })

  it("mails only workspace admins with a PDF attachment, scoped to the week", async () => {
    const { generateWeeklySummary } = await import("@/lib/server/reports")

    await generateWeeklySummary("ws-1", new Date("2026-10-08T05:00:00.000Z"))

    expect(workspaceMemberFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { workspaceId: "ws-1", role: "admin" } })
    )
    expect(dealGroupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          deletedAt: null,
          closedAt: { gte: new Date("2026-09-27T19:00:00.000Z"), lt: new Date("2026-10-04T19:00:00.000Z") },
        }),
      })
    )
    expect(redisSet).toHaveBeenCalledWith(
      "reports:weekly:ws-1:2026-09-28",
      "1",
      expect.objectContaining({ nx: true })
    )
    expect(resendSend).toHaveBeenCalledTimes(1)
    const payload = resendSend.mock.calls[0][0] as { to: string; attachments: { filename: string; content: Buffer }[] }
    expect(payload.to).toBe("admin@example.com")
    expect(payload.attachments[0].filename).toBe("haftalik-hisobot-2026-09-28.pdf")
    expect(Buffer.isBuffer(payload.attachments[0].content)).toBe(true)
  })

  it("does not send twice for the same week", async () => {
    redisSet.mockResolvedValue(null)
    const { generateWeeklySummary } = await import("@/lib/server/reports")

    await generateWeeklySummary("ws-1", new Date("2026-10-08T05:00:00.000Z"))

    expect(resendSend).not.toHaveBeenCalled()
  })
})
