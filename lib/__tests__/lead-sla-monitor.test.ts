import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  loadLeadPipelines: vi.fn(),
  emitLeadStatusChanged: vi.fn(),
  broadcastRealtime: vi.fn(async () => undefined),
  listLeadsPastThreshold: vi.fn(),
  hasRecentLeadSlaBreach: vi.fn(),
  createLeadSlaNotifications: vi.fn(),
  autoCloseLead: vi.fn(),
}))

vi.mock("@/lib/server/automations/lead-runner", () => ({ loadLeadPipelines: mocks.loadLeadPipelines }))
vi.mock("@/lib/server/events", () => ({ emitEvent: vi.fn(), emitLeadStatusChanged: mocks.emitLeadStatusChanged }))
vi.mock("@/lib/server/realtime", () => ({ broadcastRealtime: mocks.broadcastRealtime }))
vi.mock("@/lib/server/lead-stages", () => ({ normalizeLeadStageId: (value?: string | null) => value ?? null }))
vi.mock("@/lib/server/services/lead-sla-monitor.repository", () => ({
  listLeadSlaWorkspaces: vi.fn(async () => [{ id: "ws-1" }]),
  listWorkspaceAdminUserIds: vi.fn(async () => ["admin-1"]),
  createLeadSlaBreachTimelineEvent: vi.fn(),
  createLeadAutoClosedNotification: vi.fn(async () => undefined),
  listLeadsPastThreshold: mocks.listLeadsPastThreshold,
  hasRecentLeadSlaBreach: mocks.hasRecentLeadSlaBreach,
  createLeadSlaNotifications: mocks.createLeadSlaNotifications,
  autoCloseLead: mocks.autoCloseLead,
}))

import { processLeadSlaMonitor } from "@/lib/server/services/lead-sla-monitor.service"

const now = new Date("2026-12-29T12:00:00Z")
const HOUR = 3_600_000
const stage = (id: string, name: string, isConversion = false) => ({ id, name, isCustom: true, isConversion })

describe("processLeadSlaMonitor", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.hasRecentLeadSlaBreach.mockResolvedValue(false)
    mocks.listLeadsPastThreshold.mockResolvedValue([])
    mocks.autoCloseLead.mockResolvedValue(true)
    mocks.loadLeadPipelines.mockResolvedValue([
      {
        id: "p-1",
        stages: [
          stage("st_new", "Yangi lid"),
          stage("st_nocall", "Bog‘lanib bo'lmadi"),
          stage("st_think", "O'ylab ko'radi"),
          stage("st_place", "Joylab berildi"),
          stage("st_won", "Bitimga o'tdi", true),
        ],
      },
    ])
  })

  it("haqiqiy voronka ustunlarini ID'si emas, nomi va o'rni bo'yicha topadi", async () => {
    await processLeadSlaMonitor(now)

    expect(mocks.listLeadsPastThreshold.mock.calls.map(([query]) => query)).toEqual([
      { workspaceId: "ws-1", statuses: ["NEW", "st_new"], threshold: new Date(now.getTime() - 2 * HOUR) },
      { workspaceId: "ws-1", statuses: ["st_nocall"], threshold: new Date(now.getTime() - 168 * HOUR) },
      { workspaceId: "ws-1", statuses: ["st_think"], threshold: new Date(now.getTime() - 480 * HOUR) },
    ])
  })

  it("yangi lid haqida ogohlantiradi, kutib qolganini yopadi va hodisani doska bilan robotlarga yetkazadi", async () => {
    mocks.listLeadsPastThreshold.mockImplementation(async ({ statuses }: { statuses: string[] }) =>
      statuses.includes("st_new")
        ? [{ id: "l-new", ownerId: "user-1", title: "Ali", status: "st_new" }]
        : statuses.includes("st_nocall")
          ? [{ id: "l-old", ownerId: null, title: "Vali", status: "st_nocall" }]
          : []
    )

    await expect(processLeadSlaMonitor(now)).resolves.toEqual({ slaBreaches: 1, autoMoved: 1 })

    expect(mocks.createLeadSlaNotifications).toHaveBeenCalledWith(
      expect.objectContaining({ leadId: "l-new", userIds: ["user-1", "admin-1"] })
    )
    expect(mocks.autoCloseLead).toHaveBeenCalledOnce()
    expect(mocks.autoCloseLead).toHaveBeenCalledWith(
      expect.objectContaining({ leadId: "l-old", fromStatus: "st_nocall", toStatus: "JUNK" })
    )
    expect(mocks.emitLeadStatusChanged).toHaveBeenCalledWith(
      expect.objectContaining({ leadId: "l-old", fromStatus: "st_nocall", toStatus: "JUNK" })
    )
    expect(mocks.broadcastRealtime).toHaveBeenCalledWith("ws-1", {
      type: "lead.updated",
      payload: expect.objectContaining({ leadId: "l-old", previousStatus: "st_nocall" }),
    })
  })

  it("shu orada boshqa bosqichga o'tgan lid yopildi deb e'lon qilinmaydi", async () => {
    mocks.listLeadsPastThreshold.mockImplementation(async ({ statuses }: { statuses: string[] }) =>
      statuses.includes("st_think") ? [{ id: "l-moved", ownerId: "user-1", title: "Vali", status: "st_think" }] : []
    )
    mocks.autoCloseLead.mockResolvedValue(false)

    await expect(processLeadSlaMonitor(now)).resolves.toEqual({ slaBreaches: 0, autoMoved: 0 })

    expect(mocks.emitLeadStatusChanged).not.toHaveBeenCalled()
    expect(mocks.broadcastRealtime).not.toHaveBeenCalled()
  })
})
