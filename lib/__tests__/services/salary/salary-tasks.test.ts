import { beforeEach, describe, expect, it, vi } from "vitest"

interface Log {
  action: string
  timestamp: Date
  metadata?: unknown
}
interface Row {
  id: string
  kind: string
  date: Date
  amountCents: bigint
  description: string
}

const state = vi.hoisted(() => ({
  configs: [] as Record<string, unknown>[],
  members: [] as { workspaceId: string; userId: string; createdAt: Date }[],
  rules: [] as Record<string, unknown>[],
  logs: [] as { action: string; timestamp: Date; metadata?: unknown }[],
  rows: [] as { id: string; kind: string; date: Date; amountCents: bigint; description: string }[],
}))

vi.mock("@/lib/server/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/server/services/analytics/workspace-time-zone", () => ({
  getWorkspaceTimeZone: async () => "Asia/Tashkent",
}))
vi.mock("@/lib/server/db", () => ({
  prisma: {
    salaryConfig: { findMany: async () => state.configs },
    workspaceMember: { findMany: async () => state.members },
    penaltyRule: { findMany: async () => state.rules },
    presenceLog: {
      findMany: async ({ where }: { where: { timestamp: { gte: Date; lt: Date } } }) =>
        state.logs.filter((log) => log.timestamp >= where.timestamp.gte && log.timestamp < where.timestamp.lt),
      findFirst: async ({ where }: { where: { timestamp: { lt: Date } } }) =>
        state.logs.filter((log) => log.timestamp < where.timestamp.lt).at(-1) ?? null,
    },
    salaryAdjustment: {
      findMany: async ({ where }: { where: { date: { gte: Date } } }) =>
        state.rows.filter((row) => row.kind === "DAILY_ACCRUAL" && row.date >= where.date.gte),
      createMany: async ({ data }: { data: Row[] }) => {
        const fresh = data.filter((row) => !state.rows.some((existing) => existing.id === row.id))
        state.rows.push(...fresh)
        return { count: fresh.length }
      },
    },
  },
}))

import { processDailySalaryAccrual, processSalaryLatePenalties } from "@/lib/server/services/salary-tasks"

/** Toshkent vaqti (UTC+5) */
const local = (day: string, time: string) => new Date(`${day}T${time}:00+05:00`)
const log = (action: string, day: string, time: string, metadata?: unknown): Log => ({
  action,
  timestamp: local(day, time),
  metadata,
})
const penalties = () =>
  state.rows.filter((row) => row.kind === "PENALTY").map((row) => [row.date.toISOString().slice(0, 10), Number(row.amountCents)])

const RULES = [
  { id: "r5", code: "LATE_5MIN", label: "5+ daqiqa kech kelish", amountCents: BigInt(500), thresholdMinutes: 5 },
  { id: "r30", code: "LATE_30MIN", label: "30+ daqiqa kech kelish", amountCents: BigInt(3000), thresholdMinutes: 30 },
  { id: "ra", code: "ABSENT", label: "Ishga kelmaslik", amountCents: BigInt(9000), thresholdMinutes: 1 },
  { id: "re", code: "EARLY_LEAVE", label: "Erta ketish", amountCents: BigInt(700), thresholdMinutes: null },
]

describe("salary tasks", () => {
  beforeEach(() => {
    state.configs = [
      {
        workspaceId: "ws-1",
        userId: "u-1",
        baseMonthlyCents: BigInt(2_200_000), // 2026-iyun: 22 ish kuni → kuniga 100 000
        workStartTime: "09:00",
        workEndTime: "18:00",
        workDaysJson: [1, 2, 3, 4, 5],
        updatedAt: local("2026-06-01", "12:00"),
      },
    ]
    state.members = [{ workspaceId: "ws-1", userId: "u-1", createdAt: local("2026-01-05", "12:00") }]
    state.rules = RULES
    state.logs = []
    state.rows = []
  })

  it("measures lateness from work start in workspace time to the clock-in, not to the check", async () => {
    // Hali kelmagan: kutiladi
    await processSalaryLatePenalties(local("2026-06-03", "11:00"))
    expect(state.rows).toEqual([])

    state.logs = [log("CLOCK_IN", "2026-06-03", "09:07")]
    await processSalaryLatePenalties(local("2026-06-03", "17:00"))
    await processSalaryLatePenalties(local("2026-06-03", "17:05"))

    expect(penalties()).toEqual([["2026-06-03", -500]])
    expect(state.rows[0].description).toContain("7 daqiqa kech")
  })

  it("does not penalize on the day the schedule was saved or when the threshold is not reached", async () => {
    state.logs = [log("CLOCK_IN", "2026-06-01", "11:00"), log("CLOCK_OUT", "2026-06-01", "18:00"), log("CLOCK_IN", "2026-06-02", "09:03")]
    await processSalaryLatePenalties(local("2026-06-01", "19:00"))
    await processSalaryLatePenalties(local("2026-06-02", "19:00"))
    expect(state.rows).toEqual([])
  })

  it("settles every finished working day once, including days missed while the worker was down", async () => {
    state.logs = [
      // Seshanba: 40 daqiqa kech, 1 soat erta ketgan
      log("CLOCK_IN", "2026-06-02", "09:40"),
      log("CLOCK_OUT", "2026-06-02", "17:00"),
      // Chorshanba: kelmagan. Payshanba: brauzer yopilib, sessiya avtomatik tugagan
      log("CLOCK_IN", "2026-06-04", "08:55"),
      log("CLOCK_OUT", "2026-06-04", "15:00", { auto: true, reason: "stale_session" }),
    ]
    const friday = local("2026-06-05", "00:10")
    await processDailySalaryAccrual(friday)
    await processDailySalaryAccrual(friday)

    const accruals = state.rows.filter((row) => row.kind === "DAILY_ACCRUAL")
    expect(accruals.map((row) => [row.date.toISOString(), Number(row.amountCents)])).toEqual([
      ["2026-06-01T00:00:00.000Z", 100_000],
      ["2026-06-02T00:00:00.000Z", 100_000],
      ["2026-06-03T00:00:00.000Z", 100_000],
      ["2026-06-04T00:00:00.000Z", 100_000],
    ])
    expect(penalties()).toEqual([
      ["2026-06-02", -3000],
      ["2026-06-02", -700],
      ["2026-06-03", -9000],
    ])
  })

  it("does not call an employee absent while a session from the previous day is still open", async () => {
    state.logs = [log("CLOCK_IN", "2026-06-02", "08:50")]
    await processDailySalaryAccrual(local("2026-06-04", "00:10"))
    expect(penalties()).toEqual([])
  })

  it("does not take the end of yesterday's session after midnight for today's attendance", async () => {
    state.logs = [
      log("CLOCK_IN", "2026-06-02", "08:50"),
      log("CLOCK_OUT", "2026-06-03", "00:20"),
      log("CLOCK_IN", "2026-06-03", "09:40"),
      log("CLOCK_OUT", "2026-06-04", "00:05"),
    ]
    await processDailySalaryAccrual(local("2026-06-05", "00:10"))
    // Chorshanba: 40 daqiqa kech. Payshanba: kelmagan
    expect(penalties()).toEqual([
      ["2026-06-03", -3000],
      ["2026-06-04", -9000],
    ])
  })

  it("ignores a pause of yesterday's session that ended after midnight", async () => {
    state.logs = [
      log("CLOCK_IN", "2026-06-02", "08:50"),
      log("GO_AWAY", "2026-06-03", "00:10"),
      log("CLOCK_OUT", "2026-06-03", "00:20"),
      log("CLOCK_IN", "2026-06-03", "09:40"),
      log("GO_AWAY", "2026-06-04", "00:01"),
      log("CLOCK_OUT", "2026-06-04", "00:05"),
    ]
    await processDailySalaryAccrual(local("2026-06-05", "00:10"))
    // Chorshanba: 40 daqiqa kech. Payshanba: kelmagan
    expect(penalties()).toEqual([
      ["2026-06-03", -3000],
      ["2026-06-04", -9000],
    ])
  })

  it("does not pay or penalize a re-added employee for the time away", async () => {
    state.members[0].createdAt = local("2026-06-03", "10:00")
    await processDailySalaryAccrual(local("2026-06-05", "00:10"))

    const accruals = state.rows.filter((row) => row.kind === "DAILY_ACCRUAL")
    expect(accruals.map((row) => row.date.toISOString().slice(0, 10))).toEqual(["2026-06-03", "2026-06-04"])
    expect(penalties()).toEqual([["2026-06-04", -9000]])
  })

  it("skips former members", async () => {
    state.members = []
    await processDailySalaryAccrual(local("2026-06-05", "00:10"))
    expect(state.rows).toEqual([])
  })
})
