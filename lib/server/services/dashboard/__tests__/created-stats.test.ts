import { beforeEach, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  groupBy: vi.fn(),
  count: vi.fn(),
  branches: vi.fn(),
  members: vi.fn(),
  users: vi.fn(),
  pipelines: vi.fn(),
}))

vi.mock("@/lib/server/db", () => {
  const empty = { findMany: async () => [], findFirst: async () => null, count: async () => 0, groupBy: async () => [] }
  const models: Record<string, unknown> = {
    deal: { ...empty, groupBy: mocks.groupBy, count: mocks.count },
    branch: { ...empty, findMany: mocks.branches },
    leadSource: { ...empty, findMany: async () => [{ id: "src-1", name: "Instagram" }] },
    pipeline: { ...empty, findMany: mocks.pipelines },
    user: { ...empty, findMany: mocks.users },
    workspaceMember: { ...empty, findMany: mocks.members },
  }
  return { prisma: new Proxy({}, { get: (_target, model: string) => models[model] ?? empty }) }
})

import { buildOpenDealWhere } from "@/lib/server/services/analytics/deal-outcome"
import { fetchDashboardStatsOptimized } from "@/lib/server/services/dashboard/optimized-stats"

const row = (keys: Record<string, unknown>, count: number, valueCents: number) => ({
  ...keys,
  _count: { _all: count },
  _sum: { valueCents },
})
const isOpenOnly = (where: { AND?: unknown[] }) => JSON.stringify(where.AND ?? []).includes(JSON.stringify(buildOpenDealWhere()))

beforeEach(() => {
  // Davrda 10 ta bitim yaratilgan (2 tasi USD), 4 tasi yopilgan; oldingi davrda 5 ta yaratilgan
  mocks.groupBy.mockImplementation(async ({ by, where }: { by: string[]; where: { AND?: unknown[] } }) => {
    if (by.includes("stageId")) {
      return [
        row({ stageId: "s-1", pipelineId: "p-1", currency: "UZS" }, 8, 800),
        row({ stageId: "s-1", pipelineId: "p-1", currency: "USD" }, 2, 50),
      ]
    }
    if (by.includes("ownerId") && isOpenOnly(where)) {
      return [
        row({ ownerId: "u-1", branchId: null, currency: "UZS" }, 3, 300),
        row({ ownerId: "u-gone", branchId: null, currency: "UZS" }, 2, 200),
        row({ ownerId: null, branchId: null, currency: "UZS" }, 1, 100),
      ]
    }
    if (by.includes("leadSourceId") && !isOpenOnly(where)) {
      return [
        row({ leadSourceId: "src-1", currency: "UZS" }, 3, 100),
        row({ leadSourceId: null, currency: "UZS" }, 7, 700),
      ]
    }
    if (by.includes("branchId")) {
      return [
        row({ ownerId: "u-1", branchId: "b-2", currency: "UZS" }, 2, 200),
        row({ ownerId: "u-1", branchId: null, currency: "USD" }, 1, 30),
      ]
    }
    return []
  })
  mocks.count.mockImplementation(async ({ where }: { where: { AND?: unknown[] } }) => (where.AND ? 0 : 5))
  mocks.branches.mockResolvedValue([
    { id: "b-1", name: "Chilonzor" },
    { id: "b-2", name: "Yunusobod" },
  ])
  mocks.members.mockResolvedValue([{ userId: "u-1", branchId: "b-1", user: { id: "u-1", name: "Ali" } }])
  mocks.users.mockResolvedValue([{ id: "u-gone", name: "Vali" }])
  mocks.pipelines.mockResolvedValue([])
})

const fetchStats = (branchIdFilter?: string) =>
  fetchDashboardStatsOptimized({
    branchIdFilter,
    workspaceId: "ws-1",
    userId: "u-1",
    period: "thisMonth",
    canViewAllDeals: true,
    canViewAllTasks: true,
    timeZone: "Asia/Tashkent",
    currency: "UZS",
  } as Parameters<typeof fetchDashboardStatsOptimized>[0])

it("counts every deal created in the period, also the closed ones, and ranks branches by won value", async () => {
  const stats = await fetchStats()

  expect(stats).toMatchObject({
    createdCount: 10,
    createdValueCents: 800,
    createdCountTrend: 100,
    otherCurrencyCreatedCount: 2,
    totalOpenCount: 6,
    wonCount: 3,
    otherCurrencyWonCount: 1,
  })
  expect(stats.branches.map((branch) => branch.id)).toEqual(["b-2", "b-1"])
})

it("does not lose deals without a source, without an owner or owned by somebody outside the member list", async () => {
  const stats = await fetchStats()

  expect(stats.leadSources.map(({ name, dealCount }) => [name, dealCount])).toEqual([["Manbasiz", 7], ["Instagram", 3]])
  expect(stats.managers).toEqual([
    { id: "u-1", name: "Ali", dealCount: 3, totalValueCents: 300 },
    { id: "u-gone", name: "Vali", dealCount: 2, totalValueCents: 200 },
    { id: "", name: "Mas'ulsiz", dealCount: 1, totalValueCents: 100 },
  ])
})

it("lists only deal pipelines", async () => {
  mocks.pipelines.mockClear()
  await fetchStats()

  expect(mocks.pipelines.mock.calls.map(([args]) => args.where.entityType)).toEqual(["deals", "deals"])
})

// Bitim yaratishda filial yozilmaydi: aks holda filial filtri va filiallar jadvali doim nol ko'rsatardi
it("counts a deal without its own branch under the branch of its owner", async () => {
  const stats = await fetchStats("b-1")

  expect(stats.branches.find((branch) => branch.id === "b-1")).toMatchObject({ dealCount: 3, totalValueCents: 300 })
  expect(mocks.groupBy.mock.calls.every(([{ where }]) => where.OR.length === 2)).toBe(true)
  expect(mocks.groupBy.mock.calls[0][0].where.OR).toEqual([
    { branchId: "b-1" },
    { branchId: null, owner: { memberships: { some: { workspaceId: "ws-1", branchId: "b-1" } } } },
  ])
})
