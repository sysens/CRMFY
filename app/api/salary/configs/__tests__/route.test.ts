import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  hasPermissionForAuth: vi.fn(),
  processDailySalaryAccrual: vi.fn(),
  prisma: {
    workspaceMember: { findUnique: vi.fn(), findMany: vi.fn() },
    salaryConfig: { findMany: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
  },
}))

vi.mock("@/lib/server/api-handler", () => ({
  withAuth: (handler: (req: NextRequest, auth: unknown) => unknown) => (req: NextRequest) =>
    handler(req, { user: { id: "boss" }, workspace: { id: "ws-1" }, member: { role: "custom" } }),
}))
vi.mock("@/lib/server/permissions", () => ({ hasPermissionForAuth: mocks.hasPermissionForAuth }))
vi.mock("@/lib/server/db", () => ({ prisma: mocks.prisma }))
vi.mock("@/lib/server/services/salary-tasks", () => ({
  processDailySalaryAccrual: mocks.processDailySalaryAccrual,
  toWorkDay: vi.fn(),
}))

import { DELETE, GET, POST } from "@/app/api/salary/configs/route"

const URL = "http://localhost/api/salary/configs"
const body = { userId: "u-1", baseMonthlyCents: 500_000_000, workStartTime: "09:00", workEndTime: "18:00", workDays: [1, 2, 3] }
const post = (data: unknown) =>
  (POST as unknown as (req: NextRequest) => Promise<Response>)(new NextRequest(URL, { method: "POST", body: JSON.stringify(data) }))

describe("/api/salary/configs", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.hasPermissionForAuth.mockResolvedValue(true)
    mocks.prisma.workspaceMember.findUnique.mockResolvedValue({ id: "m-1" })
    mocks.prisma.salaryConfig.upsert.mockImplementation(async ({ create }) => create)
  })

  it("hides salaries from and refuses changes by users without workspace:manage", async () => {
    mocks.hasPermissionForAuth.mockResolvedValue(false)
    const list = await (GET as unknown as (req: NextRequest) => Promise<Response>)(new NextRequest(URL))

    expect(list.status).toBe(403)
    expect((await post(body)).status).toBe(403)
    expect(mocks.prisma.salaryConfig.findMany).not.toHaveBeenCalled()
    expect(mocks.prisma.salaryConfig.upsert).not.toHaveBeenCalled()
  })

  it("settles past days with the old terms before saving the new ones", async () => {
    const res = await post(body)

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      config: { baseMonthlyCents: 500_000_000, workStartTime: "09:00", workEndTime: "18:00", workDays: [1, 2, 3] },
    })
    expect(mocks.processDailySalaryAccrual).toHaveBeenCalledWith(expect.any(Date), { workspaceId: "ws-1", userId: "u-1" })
    expect(mocks.processDailySalaryAccrual.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.prisma.salaryConfig.upsert.mock.invocationCallOrder[0]
    )
  })

  it("rejects people outside the workspace and invalid schedules", async () => {
    expect((await post({ ...body, workEndTime: "08:00" })).status).toBe(400)
    expect((await post({ ...body, workDays: [] })).status).toBe(400)
    expect((await post({ ...body, baseMonthlyCents: 0 })).status).toBe(400)

    mocks.prisma.workspaceMember.findUnique.mockResolvedValue(null)
    expect((await post(body)).status).toBe(404)
    expect(mocks.prisma.salaryConfig.upsert).not.toHaveBeenCalled()
  })

  it("deletes only inside the caller's workspace, after settling the finished days", async () => {
    mocks.prisma.salaryConfig.deleteMany.mockResolvedValue({ count: 0 })
    const res = await (DELETE as unknown as (req: NextRequest) => Promise<Response>)(
      new NextRequest(`${URL}?userId=u-9`, { method: "DELETE" })
    )
    expect(res.status).toBe(404)
    expect(mocks.prisma.salaryConfig.deleteMany).toHaveBeenCalledWith({ where: { workspaceId: "ws-1", userId: "u-9" } })
    expect(mocks.processDailySalaryAccrual).toHaveBeenCalledWith(expect.any(Date), { workspaceId: "ws-1", userId: "u-9" })
    expect(mocks.processDailySalaryAccrual.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.prisma.salaryConfig.deleteMany.mock.invocationCallOrder[0]
    )
  })
})
