import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  prisma: {
    salesTarget: { findMany: vi.fn() },
    workspaceMember: { findMany: vi.fn(), count: vi.fn() },
    deal: { findMany: vi.fn() },
  },
}))
vi.mock("@/lib/server/db", () => ({ prisma: mocks.prisma }))

import { fetchTargetStats, type TargetStatsInput } from "@/lib/server/services/dashboard/target-stats"

const monthTarget = (startDate: string, endDate: string, userId: string | null = null) => ({
  id: startDate,
  userId,
  period: "monthly",
  targetCents: 100_000,
  startDate: new Date(`${startDate}T00:00:00.000Z`),
  endDate: new Date(`${endDate}T23:59:59.999Z`),
})
const octoberTarget = monthTarget("2026-10-01", "2026-10-31")

type DateWindow = { startDate: { lte: Date }; endDate: { gte: Date } }
/** Reja nomzodlari so'rovi haqiqiy bazadagidek sana oynalari bo'yicha filtrlanadi; ikkinchi so'rov — xodimlar rejalari */
const storeTargets = (targets: ReturnType<typeof monthTarget>[]) =>
  mocks.prisma.salesTarget.findMany.mockImplementation(async ({ where }) => {
    if (!where.AND) return []
    const windows: DateWindow[] = where.AND[1].OR ?? [where.AND[1]]
    return targets.filter((target) =>
      windows.some((window) => target.startDate <= window.startDate.lte && target.endDate >= window.endDate.gte)
    )
  })

const input = (overrides: Partial<TargetStatsInput> = {}): TargetStatsInput => ({
  workspaceId: "ws-1",
  period: "thisMonth",
  start: new Date("2026-09-30T19:00:00.000Z"),
  end: new Date("2026-10-10T07:00:00.000Z"),
  now: new Date("2026-10-10T07:00:00.000Z"),
  periodWonValueCents: 0,
  baseWhere: { workspaceId: "ws-1" } as TargetStatsInput["baseWhere"],
  currency: "UZS",
  timeZone: "Asia/Tashkent",
  userId: "u-1",
  canViewAllDeals: true,
  ...overrides,
})

describe("fetchTargetStats", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    storeTargets([octoberTarget])
    mocks.prisma.workspaceMember.findMany.mockResolvedValue([])
    mocks.prisma.deal.findMany.mockResolvedValue([])
  })

  it("counts deals of the workspace-local target days, not of the UTC days", async () => {
    const stats = await fetchTargetStats(input())

    const { closedAt } = mocks.prisma.deal.findMany.mock.calls[0][0].where
    expect(closedAt.gte.toISOString()).toBe("2026-09-30T19:00:00.000Z")
    expect(closedAt.lte.toISOString()).toBe("2026-10-31T18:59:59.999Z")
    expect(stats?.chartData?.[0]?.date).toBe("2026-10-01")
    expect(stats?.chartData?.at(-1)?.date).toBe("2026-10-31")
  })

  it("does not match a target that starts on the day after a completed period", async () => {
    // O'tgan oy (sentabr): davr oxiri 1-oktabr 00:00 (Toshkent) — eksklyuziv
    await fetchTargetStats(
      input({ start: new Date("2026-08-31T19:00:00.000Z"), end: new Date("2026-09-30T19:00:00.000Z") })
    )

    const [inPeriod, current] = mocks.prisma.salesTarget.findMany.mock.calls[0][0].where.AND[1].OR
    expect(inPeriod.startDate.lte.getTime()).toBeLessThan(octoberTarget.startDate.getTime())
    expect(inPeriod.endDate.gte.toISOString()).toBe("2026-09-01T00:00:00.000Z")
    expect(current.startDate.lte.toISOString()).toBe("2026-10-10T12:00:00.000Z")
  })

  it("shows the target of the selected period, and the current one only when the period has none", async () => {
    // Toshkent: 2-oktabr, 12:00. Sentabr rejasi oxirgi 7 kunning ko'p qismini qoplaydi, lekin joriysi — oktabr
    const now = new Date("2026-10-02T07:00:00.000Z")
    storeTargets([octoberTarget, monthTarget("2026-09-01", "2026-09-30"), monthTarget("2026-08-01", "2026-08-31")])
    const pick = async (start: string, end: string) =>
      (await fetchTargetStats(input({ now, start: new Date(start), end: new Date(end) })))?.startDate

    expect(await pick("2026-09-25T19:00:00.000Z", now.toISOString())).toBe("2026-10-01")
    expect(await pick("2026-08-31T19:00:00.000Z", "2026-09-30T19:00:00.000Z")).toBe("2026-09-01")
    // 20-avgust – 5-sentabr: avgust ko'proq mos keladi
    expect(await pick("2026-08-19T19:00:00.000Z", "2026-09-05T18:59:59.999Z")).toBe("2026-08-01")
    expect(await pick("2026-05-31T19:00:00.000Z", "2026-06-30T18:59:59.999Z")).toBe("2026-10-01")
  })

  it("prefers a restricted user's own target, but not one from outside the selected period", async () => {
    storeTargets([octoberTarget, monthTarget("2026-09-01", "2026-09-30"), { ...monthTarget("2026-10-01", "2026-10-31", "u-1"), targetCents: 7_000 }])
    mocks.prisma.workspaceMember.count.mockResolvedValue(4)

    expect(await fetchTargetStats(input({ canViewAllDeals: false }))).toMatchObject({ startDate: "2026-10-01", targetCents: 7_000 })
    expect(
      await fetchTargetStats(
        input({ canViewAllDeals: false, start: new Date("2026-08-31T19:00:00.000Z"), end: new Date("2026-09-30T19:00:00.000Z") })
      )
    ).toMatchObject({ startDate: "2026-09-01", targetCents: 25_000 })
  })

  it("counts ownerless deals and splits the company target between all employees also under a branch filter", async () => {
    const member = (userId: string, branchId: string | null) => ({
      userId,
      branchId,
      role: "member",
      customRole: null,
      user: { name: userId, email: `${userId}@crm.test` },
    })
    mocks.prisma.workspaceMember.findMany.mockResolvedValue([
      member("u-1", "b-1"),
      member("u-2", null),
      member("u-3", null),
      member("u-4", "b-2"),
    ])
    const closedAt = new Date("2026-10-05T07:00:00.000Z")
    mocks.prisma.deal.findMany.mockResolvedValue([
      { ownerId: "u-2", valueCents: 30_000, closedAt },
      { ownerId: null, valueCents: 20_000, closedAt },
    ])

    const stats = await fetchTargetStats(
      input({ branchIdFilter: "b-1" })
    )

    expect(stats).toMatchObject({ actualCents: 50_000, fulfillment: 50 })
    expect(stats?.performers).toMatchObject([
      { userId: "u-2", actualCents: 30_000, targetCents: 25_000, sharePercent: 60 },
      { userId: "u-1", actualCents: 0, targetCents: 25_000 },
    ])
  })

  it("compares a personal target with the sales of its own period", async () => {
    const member = (userId: string) => ({ userId, branchId: null, role: "member", customRole: null, user: { name: userId, email: "" } })
    mocks.prisma.workspaceMember.findMany.mockResolvedValue([member("u-1"), member("u-2")])
    mocks.prisma.salesTarget.findMany.mockImplementation(async ({ where }) =>
      where.AND ? [octoberTarget] : [{ ...monthTarget("2026-01-01", "2026-12-31", "u-1"), period: "yearly", targetCents: 600_000 }]
    )
    const closedAt = new Date("2026-10-05T07:00:00.000Z")
    const october = [{ ownerId: "u-1", valueCents: 30_000, closedAt }, { ownerId: "u-2", valueCents: 25_000, closedAt }]
    mocks.prisma.deal.findMany.mockImplementation(async ({ where }) =>
      where.closedAt ? october : [...october.slice(0, 1), { ownerId: "u-1", valueCents: 270_000 }]
    )

    const stats = await fetchTargetStats(input())

    // Summa va ulush — asosiy (oktabr) reja davri, foiz — yillik rejaning o'z davri bo'yicha
    expect(stats?.performers).toMatchObject([
      { userId: "u-1", actualCents: 30_000, targetCents: 600_000, fulfillment: 50, targetPeriod: "yearly" },
      { userId: "u-2", actualCents: 25_000, targetCents: 50_000, fulfillment: 50, targetPeriod: undefined },
    ])
    const ownPeriod = mocks.prisma.deal.findMany.mock.calls.map(([args]) => args.where).find((where) => !where.closedAt)
    expect(ownPeriod.AND.at(-1).OR).toEqual([
      { ownerId: "u-1", closedAt: { gte: new Date("2025-12-31T19:00:00.000Z"), lte: new Date("2026-12-31T18:59:59.999Z") } },
    ])
  })

  it("ends the actual line today and leaves future days empty", async () => {
    mocks.prisma.deal.findMany.mockResolvedValue([
      { ownerId: "u-1", valueCents: 40_000, closedAt: new Date("2026-10-10T06:00:00.000Z") },
    ])

    const chart = (await fetchTargetStats(input()))?.chartData ?? []

    expect(chart.filter((point) => point.actual !== null).at(-1)).toMatchObject({ date: "2026-10-10", actual: 400 })
    const future = chart.filter((point) => point.date > "2026-10-10")
    expect(future.length).toBeGreaterThan(0)
    expect(future.every((point) => point.actual === null)).toBe(true)
    expect(chart.at(-1)?.target).toBe(1000)
  })
})
