import { beforeEach, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  prisma: {
    workspaceMember: { findMany: vi.fn() },
    employeePresence: { findMany: vi.fn() },
    presenceLog: { findMany: vi.fn() },
    $queryRaw: vi.fn(async () => []),
  },
}))
vi.mock("@/lib/server/db", () => ({ prisma: mocks.prisma }))

import { fetchEmployeePresenceHeatmap } from "@/lib/server/services/dashboard/presence-heatmap"

const at = (value: string) => new Date(`${value}+05:00`)
const log = (action: string, timestamp: string) => ({ userId: "u-1", action, timestamp: at(timestamp) })

async function load(now: string, presence: { status: string; updatedAt: string }, logs: ReturnType<typeof log>[]) {
  mocks.prisma.employeePresence.findMany.mockResolvedValue([
    { userId: "u-1", status: presence.status, updatedAt: at(presence.updatedAt) },
  ])
  mocks.prisma.presenceLog.findMany.mockResolvedValue(logs)
  const { employees } = await fetchEmployeePresenceHeatmap(
    { workspaceId: "ws-1", userId: "u-1", canViewAllEmployees: true, timeZone: "Asia/Tashkent" },
    at(now)
  )
  return { ...employees[0], day: (date: string) => employees[0].activities.find((activity) => activity.date === date) }
}

beforeEach(() => {
  mocks.prisma.workspaceMember.findMany.mockResolvedValue([
    { userId: "u-1", user: { id: "u-1", name: "Ali", email: "ali@crm.test" } },
  ])
})

it("lists breaks separately and does not count them as worked time", async () => {
  const employee = await load("2026-04-22T18:00:00", { status: "OFFLINE", updatedAt: "2026-04-22T17:00:00" }, [
    log("CLOCK_IN", "2026-04-22T09:00:00"),
    log("GO_AWAY", "2026-04-22T11:00:00"),
    log("GO_AVAILABLE", "2026-04-22T16:00:00"),
    log("CLOCK_OUT", "2026-04-22T17:00:00"),
  ])

  expect(employee.day("2026-04-22")).toMatchObject({
    count: 180,
    pauses: [{ from: "11:00", to: "16:00", minutes: 300 }],
  })
  expect(employee.totalMinutes).toBe(180)
})

it("counts a forgotten clock-out only until the employee was last seen", async () => {
  // Juma kuni ishdan chiqishni bosmagan, dushanba kuni hisobot ochildi
  const employee = await load("2026-04-27T10:00:00", { status: "ONLINE", updatedAt: "2026-04-24T18:00:00" }, [
    log("CLOCK_IN", "2026-04-24T09:00:00"),
  ])

  expect(employee.day("2026-04-24")?.count).toBe(540)
  expect(employee.totalMinutes).toBe(540)
  expect(employee.status).toBe("OFFLINE")
})
