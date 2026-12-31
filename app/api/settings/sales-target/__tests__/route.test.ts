import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  hasPermissionForAuth: vi.fn(),
  invalidateWorkspaceCache: vi.fn(),
  prisma: {
    workspaceMember: { findUnique: vi.fn() },
    salesTarget: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), deleteMany: vi.fn() },
  },
}))

vi.mock("@/lib/server/api-handler", () => ({
  withAuth: (handler: (req: NextRequest, auth: unknown) => unknown) => (req: NextRequest) =>
    handler(req, { user: { id: "boss", isAdmin: false }, workspace: { id: "ws-1" }, member: { role: "custom" } }),
}))
vi.mock("@/lib/server/permissions", () => ({ hasPermissionForAuth: mocks.hasPermissionForAuth }))
vi.mock("@/lib/server/cache", () => ({ invalidateWorkspaceCache: mocks.invalidateWorkspaceCache }))
vi.mock("@/lib/server/db", () => ({ prisma: mocks.prisma }))
vi.mock("@/lib/server/services/analytics/deal-outcome", () => ({ buildCurrencyWhere: vi.fn(), buildWonDealWhere: vi.fn() }))
vi.mock("@/lib/server/services/analytics/workspace-time-zone", () => ({ getWorkspaceDefaultCurrency: vi.fn() }))

import { DELETE, POST } from "@/app/api/settings/sales-target/route"

type Handler = (req: NextRequest) => Promise<Response>
const URL = "http://localhost/api/settings/sales-target"
const remove = (query: string) => (DELETE as unknown as Handler)(new NextRequest(`${URL}${query}`, { method: "DELETE" }))
const post = (data: unknown) =>
  (POST as unknown as Handler)(new NextRequest(URL, { method: "POST", body: JSON.stringify(data) }))

const june = { period: "monthly", startDate: "2026-06-01", endDate: "2026-06-30", targetAmount: 1000 }

describe("/api/settings/sales-target", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.hasPermissionForAuth.mockResolvedValue(true)
    mocks.prisma.salesTarget.findFirst.mockResolvedValue(null)
    mocks.prisma.salesTarget.create.mockImplementation(async ({ data }) => ({
      ...data,
      id: "t-1",
      createdAt: new Date(),
      updatedAt: new Date(),
    }))
  })

  it("deletes a target of the caller's workspace and refreshes the dashboard cache", async () => {
    mocks.prisma.salesTarget.deleteMany.mockResolvedValue({ count: 1 })

    expect((await remove("?id=t-1")).status).toBe(200)
    expect(mocks.prisma.salesTarget.deleteMany).toHaveBeenCalledWith({ where: { id: "t-1", workspaceId: "ws-1" } })
    expect(mocks.invalidateWorkspaceCache).toHaveBeenCalledWith("ws-1")
  })

  it("returns 404 for another workspace's target and 403 without the permission", async () => {
    mocks.prisma.salesTarget.deleteMany.mockResolvedValue({ count: 0 })
    expect((await remove("?id=foreign")).status).toBe(404)
    expect((await remove("")).status).toBe(400)

    mocks.hasPermissionForAuth.mockResolvedValue(false)
    mocks.prisma.salesTarget.deleteMany.mockClear()
    expect((await remove("?id=t-1")).status).toBe(403)
    expect(mocks.prisma.salesTarget.deleteMany).not.toHaveBeenCalled()
  })

  it("rejects an amount below one cent instead of storing 0", async () => {
    expect((await post({ ...june, targetAmount: 0.001 })).status).toBe(400)
    expect(mocks.prisma.salesTarget.create).not.toHaveBeenCalled()

    expect((await post({ ...june, targetAmount: 0.01 })).status).toBe(201)
    expect(mocks.prisma.salesTarget.create.mock.calls[0][0].data.targetCents).toBe(1)
  })

  it("moves the edited target instead of creating a second one", async () => {
    const saved = { id: "t-1", createdAt: new Date(), updatedAt: new Date() }
    const { findFirst, create, update } = mocks.prisma.salesTarget
    update.mockImplementation(async ({ data }) => ({ ...saved, ...data }))

    findFirst.mockResolvedValueOnce(saved)
    const res = await post({ ...june, id: "t-1", endDate: "2026-06-25", period: "custom" })
    expect(res.status).toBe(200)
    expect((await res.json()).target).toMatchObject({ id: "t-1", period: "custom", endDate: "2026-06-25" })
    expect(findFirst.mock.calls[0][0].where).toEqual({ id: "t-1", workspaceId: "ws-1" })
    expect(findFirst.mock.calls[1][0].where).toMatchObject({ id: { not: "t-1" }, userId: null })

    // Boshqa reja bilan kesishsa yoki reja topilmasa hech narsa yozilmaydi
    update.mockClear()
    findFirst.mockResolvedValueOnce(saved).mockResolvedValueOnce({ id: "t-2" })
    expect((await post({ ...june, id: "t-1" })).status).toBe(409)
    expect((await post({ ...june, id: "gone" })).status).toBe(404)
    expect(update).not.toHaveBeenCalled()
    expect(create).not.toHaveBeenCalled()
  })

  it("creates a personal target only for a workspace member", async () => {
    mocks.prisma.workspaceMember.findUnique.mockResolvedValueOnce(null)
    expect((await post({ ...june, userId: "stranger" })).status).toBe(400)
    expect(mocks.prisma.salesTarget.create).not.toHaveBeenCalled()

    mocks.prisma.workspaceMember.findUnique.mockResolvedValueOnce({ id: "m-1" })
    const res = await post({ ...june, userId: "u-1" })
    expect(res.status).toBe(201)
    expect((await res.json()).target).toMatchObject({ userId: "u-1", targetAmount: 1000, startDate: "2026-06-01", endDate: "2026-06-30" })
    // Boshqa xodimning yoki kompaniyaning rejasi to'qnashuv hisoblanmaydi
    expect(mocks.prisma.salesTarget.findFirst.mock.calls.every(([args]) => args.where.userId === "u-1")).toBe(true)
  })
})
