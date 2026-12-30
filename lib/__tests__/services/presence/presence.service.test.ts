import { beforeEach, describe, expect, it, vi } from "vitest"

import type {
  PresenceCurrentState,
  PresenceLogRecord,
  PresenceRecord,
  PresenceSyncProvider,
  PresenceTimelineRecord,
} from "@/lib/server/services/presence"

const findCurrentPresence = vi.fn()
const upsertPresence = vi.fn()
const createPresenceLog = vi.fn()
const listPresenceLogs = vi.fn()
const listCurrentPresences = vi.fn()
const listIntervalLogs = vi.fn()
const listPriorLogs = vi.fn()
const updateUnchangedPresence = vi.fn()
const listStalePresences = vi.fn()

vi.mock("@/lib/server/services/presence/presence.repository", () => ({
  findCurrentPresence,
  upsertPresence,
  createPresenceLog,
  listPresenceLogs,
  listCurrentPresences,
  listIntervalLogs,
  listPriorLogs,
  updateUnchangedPresence,
  listStalePresences,
}))

vi.mock("@/lib/server/logger", () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
  },
}))

vi.mock("@/lib/server/services/analytics/workspace-time-zone", () => ({
  getWorkspaceTimeZone: vi.fn(async () => "UTC"),
}))

function createPresence(overrides: Partial<PresenceRecord>): PresenceRecord {
  const now = new Date("2026-04-22T09:00:00.000Z")
  return {
    id: overrides.id ?? "presence-1",
    workspaceId: overrides.workspaceId ?? "ws-1",
    userId: overrides.userId ?? "user-1",
    status: overrides.status ?? "OFFLINE",
    clockedInAt: overrides.clockedInAt ?? null,
    clockedOutAt: overrides.clockedOutAt ?? null,
    totalMinutesToday: overrides.totalMinutesToday ?? 0,
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
  }
}

function createLog(overrides: Partial<PresenceLogRecord>): PresenceLogRecord {
  return {
    id: overrides.id ?? "log-1",
    workspaceId: overrides.workspaceId ?? "ws-1",
    userId: overrides.userId ?? "user-1",
    action: overrides.action ?? "CLOCK_IN",
    timestamp: overrides.timestamp ?? new Date("2026-04-22T09:00:00.000Z"),
    ipAddress: overrides.ipAddress ?? null,
    userAgent: overrides.userAgent ?? null,
    user: overrides.user ?? {
      id: overrides.userId ?? "user-1",
      name: "User",
      email: "user@example.com",
      avatarUrl: null,
    },
  }
}

function createTimeline(overrides: Partial<PresenceTimelineRecord>): PresenceTimelineRecord {
  return {
    userId: overrides.userId ?? "user-1",
    action: overrides.action ?? "CLOCK_IN",
    timestamp: overrides.timestamp ?? new Date("2026-04-22T09:00:00.000Z"),
  }
}

class TestPresenceSyncProvider implements PresenceSyncProvider {
  readonly setAvailable = vi.fn(async (_input: { workspaceId: string; userId: string }): Promise<void> => {})
  readonly setAway = vi.fn(async (_input: { workspaceId: string; userId: string }): Promise<void> => {})
  readonly setOffline = vi.fn(async (_input: { workspaceId: string; userId: string }): Promise<void> => {})
}

describe("PresenceService", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    findCurrentPresence.mockResolvedValue(null)
    upsertPresence.mockImplementation(async (input: PresenceCurrentState & { workspaceId?: string; userId?: string }) =>
      createPresence({
        workspaceId: input.workspaceId ?? "ws-1",
        userId: input.userId ?? "user-1",
        status: input.status,
        clockedInAt: input.clockedInAt,
        clockedOutAt: input.clockedOutAt,
        totalMinutesToday: input.totalMinutesToday,
      })
    )
    createPresenceLog.mockResolvedValue(undefined)
    listPresenceLogs.mockResolvedValue([])
    listCurrentPresences.mockResolvedValue([])
    listIntervalLogs.mockResolvedValue([])
    listPriorLogs.mockResolvedValue([])
    updateUnchangedPresence.mockResolvedValue(true)
    listStalePresences.mockResolvedValue([])
  })

  it("adds worked minutes on clock out and syncs offline provider state", async () => {
    const syncProvider = new TestPresenceSyncProvider()
    const { PresenceService } = await import("@/lib/server/services/presence")

    findCurrentPresence.mockResolvedValue(
      createPresence({
        status: "ONLINE",
        clockedInAt: new Date("2026-04-22T09:00:00.000Z"),
        totalMinutesToday: 15,
      })
    )

    const service = new PresenceService(syncProvider)
    const result = await service.update({
      workspaceId: "ws-1",
      userId: "user-1",
      action: "CLOCK_OUT",
      ipAddress: "127.0.0.1",
      userAgent: "vitest",
      now: new Date("2026-04-22T10:00:00.000Z"),
    })

    expect(upsertPresence).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "OFFLINE",
        totalMinutesToday: 75,
      })
    )
    expect(syncProvider.setOffline).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      userId: "user-1",
    })
    expect(result.totalMinutesToday).toBe(75)
  })

  it("builds KPI aggregates from presence history", async () => {
    const { PresenceService } = await import("@/lib/server/services/presence")
    const service = new PresenceService(new TestPresenceSyncProvider())

    listPresenceLogs.mockResolvedValue([
      createLog({ action: "CLOCK_OUT", timestamp: new Date("2026-04-22T10:00:00.000Z") }),
    ])
    listCurrentPresences.mockResolvedValue([
      {
        ...createPresence({
          status: "OFFLINE",
          clockedInAt: new Date("2026-04-22T09:00:00.000Z"),
        }),
        user: createLog({}).user,
      },
    ])
    listIntervalLogs.mockResolvedValue([
      createTimeline({ action: "CLOCK_IN", timestamp: new Date("2026-04-22T09:00:00.000Z") }),
      createTimeline({ action: "GO_AWAY", timestamp: new Date("2026-04-22T09:30:00.000Z") }),
      createTimeline({ action: "GO_AVAILABLE", timestamp: new Date("2026-04-22T09:45:00.000Z") }),
      createTimeline({ action: "CLOCK_OUT", timestamp: new Date("2026-04-22T10:00:00.000Z") }),
    ])
    listPriorLogs.mockResolvedValue([])

    const result = await service.getHistory({
      workspaceId: "ws-1",
      userId: "user-1",
      from: new Date("2026-04-22T09:00:00.000Z"),
      to: new Date("2026-04-22T10:30:00.000Z"),
      limit: 100,
    })

    expect(result.logs).toHaveLength(1)
    expect(result.dailyStats).toHaveLength(1)
    expect(result.dailyStats[0]).toEqual(
      expect.objectContaining({
        clockInCount: 1,
        onlineMinutes: 45,
        awayMinutes: 15,
        offlineMinutes: 30,
        statusTransitions: 4,
        lastAction: "CLOCK_OUT",
      })
    )
  })

  it("keeps the original clockedInAt on a repeated CLOCK_IN", async () => {
    const { PresenceService } = await import("@/lib/server/services/presence")
    const clockedInAt = new Date("2026-04-22T09:00:00.000Z")
    findCurrentPresence.mockResolvedValue(
      createPresence({ status: "ONLINE", clockedInAt, updatedAt: clockedInAt })
    )

    const service = new PresenceService(new TestPresenceSyncProvider())
    const result = await service.update({
      workspaceId: "ws-1",
      userId: "user-1",
      action: "CLOCK_IN",
      ipAddress: null,
      userAgent: null,
      now: new Date("2026-04-22T11:00:00.000Z"),
    })

    expect(result.clockedInAt).toEqual(clockedInAt)
    expect(upsertPresence).not.toHaveBeenCalled()
    expect(createPresenceLog).not.toHaveBeenCalled()
  })

  it("resets totalMinutesToday after a day rollover and counts only today's part of an overnight session", async () => {
    const { PresenceService } = await import("@/lib/server/services/presence")
    findCurrentPresence.mockResolvedValue(
      createPresence({
        status: "ONLINE",
        clockedInAt: new Date("2026-04-22T22:00:00.000Z"),
        totalMinutesToday: 300,
        updatedAt: new Date("2026-04-22T22:00:00.000Z"),
      })
    )

    const service = new PresenceService(new TestPresenceSyncProvider())
    await service.update({
      workspaceId: "ws-1",
      userId: "user-1",
      action: "CLOCK_OUT",
      ipAddress: null,
      userAgent: null,
      now: new Date("2026-04-23T01:00:00.000Z"),
    })

    // Kechagi 300 daqiqa bugunga o'tmaydi; sessiyaning faqat 00:00-01:00 qismi
    expect(upsertPresence).toHaveBeenCalledWith(expect.objectContaining({ totalMinutesToday: 60 }))
  })

  it("auto clocks out a stale session at the last known activity", async () => {
    const syncProvider = new TestPresenceSyncProvider()
    const { PresenceService } = await import("@/lib/server/services/presence")
    const lastActivity = new Date("2026-04-22T10:00:00.000Z")
    findCurrentPresence.mockResolvedValue(
      createPresence({
        status: "ONLINE",
        clockedInAt: new Date("2026-04-22T09:00:00.000Z"),
        totalMinutesToday: 0,
        updatedAt: lastActivity,
      })
    )

    const service = new PresenceService(syncProvider)
    const state = await service.getCurrentState("ws-1", "user-1", new Date("2026-04-23T08:00:00.000Z"))

    expect(createPresenceLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "CLOCK_OUT", timestamp: lastActivity })
    )
    expect(updateUnchangedPresence).toHaveBeenCalledWith(
      expect.objectContaining({ updatedAt: lastActivity }),
      expect.objectContaining({ status: "OFFLINE", totalMinutesToday: 60, updatedAt: lastActivity })
    )
    expect(syncProvider.setOffline).toHaveBeenCalled()
    expect(state.status).toBe("OFFLINE")
  })

  it("keeps a long shift open while the header keeps polling and records the last seen time", async () => {
    const { PresenceService } = await import("@/lib/server/services/presence")
    const now = new Date("2026-04-22T21:30:00.000Z")
    findCurrentPresence.mockResolvedValue(
      createPresence({
        status: "ONLINE",
        clockedInAt: new Date("2026-04-22T08:00:00.000Z"),
        totalMinutesToday: 5,
        updatedAt: new Date("2026-04-22T21:29:00.000Z"),
      })
    )

    const state = await new PresenceService(new TestPresenceSyncProvider()).getCurrentState("ws-1", "user-1", now)

    expect(state.status).toBe("ONLINE")
    expect(updateUnchangedPresence).toHaveBeenCalledWith(expect.anything(), { updatedAt: now, totalMinutesToday: 5 })
    expect(createPresenceLog).not.toHaveBeenCalled()
  })

  it("does not carry yesterday's minutes into today through the heartbeat", async () => {
    const { PresenceService } = await import("@/lib/server/services/presence")
    const now = new Date("2026-04-23T00:01:00.000Z")
    findCurrentPresence.mockResolvedValue(
      createPresence({ status: "ONLINE", totalMinutesToday: 300, updatedAt: new Date("2026-04-22T23:59:00.000Z") })
    )

    await new PresenceService(new TestPresenceSyncProvider()).getCurrentState("ws-1", "user-1", now)

    expect(updateUnchangedPresence).toHaveBeenCalledWith(expect.anything(), { updatedAt: now, totalMinutesToday: 0 })
  })

  it("closes sessions of users who left without clocking out at their last seen time", async () => {
    const { PresenceService } = await import("@/lib/server/services/presence")
    const lastSeen = new Date("2026-04-22T18:00:00.000Z")
    listStalePresences.mockResolvedValue([
      createPresence({ status: "ONLINE", clockedInAt: new Date("2026-04-22T09:00:00.000Z"), updatedAt: lastSeen }),
    ])

    await new PresenceService(new TestPresenceSyncProvider()).closeStaleSessions(new Date("2026-04-22T22:05:00.000Z"))

    expect(updateUnchangedPresence).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ status: "OFFLINE", clockedOutAt: lastSeen, totalMinutesToday: 540 })
    )
    expect(createPresenceLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "CLOCK_OUT", timestamp: lastSeen })
    )
  })

  it("does not log a second CLOCK_OUT when the session changed meanwhile", async () => {
    const { PresenceService } = await import("@/lib/server/services/presence")
    listStalePresences.mockResolvedValue([
      createPresence({ status: "ONLINE", updatedAt: new Date("2026-04-22T10:00:00.000Z") }),
    ])
    updateUnchangedPresence.mockResolvedValue(false)

    await new PresenceService(new TestPresenceSyncProvider()).closeStaleSessions(new Date("2026-04-22T22:00:00.000Z"))

    expect(createPresenceLog).not.toHaveBeenCalled()
  })

  it.each([
    ["GO_AWAY", createPresence({ status: "OFFLINE" })],
    ["CLOCK_OUT", createPresence({ status: "OFFLINE" })],
    ["CLOCK_OUT", null],
  ] as const)("ignores %s from an old tab when no session is open", async (action, current) => {
    const { PresenceService } = await import("@/lib/server/services/presence")
    findCurrentPresence.mockResolvedValue(current)

    const result = await new PresenceService(new TestPresenceSyncProvider()).update({
      workspaceId: "ws-1",
      userId: "user-1",
      action,
      ipAddress: null,
      userAgent: null,
      now: new Date("2026-04-22T12:00:00.000Z"),
    })

    expect(result.status).toBe("OFFLINE")
    expect(upsertPresence).not.toHaveBeenCalled()
    expect(createPresenceLog).not.toHaveBeenCalled()
  })

  it("does not count the rest of today as time off work", async () => {
    const { PresenceService } = await import("@/lib/server/services/presence")
    listCurrentPresences.mockResolvedValue([{ ...createPresence({}), user: createLog({}).user }])
    listIntervalLogs.mockResolvedValue([])

    const hour = 60 * 60_000
    const result = await new PresenceService(new TestPresenceSyncProvider()).getHistory({
      workspaceId: "ws-1",
      userId: "user-1",
      from: new Date(Date.now() - hour),
      to: new Date(Date.now() + 5 * hour),
      limit: 100,
    })

    expect(result.dailyStats[0].offlineMinutes).toBe(60)
  })

  it("counts an unseen open session only until the last seen time in history", async () => {
    const { PresenceService } = await import("@/lib/server/services/presence")
    listCurrentPresences.mockResolvedValue([
      {
        ...createPresence({ status: "ONLINE", updatedAt: new Date("2026-04-22T10:00:00.000Z") }),
        user: createLog({}).user,
      },
    ])
    listIntervalLogs.mockResolvedValue([createTimeline({ timestamp: new Date("2026-04-22T09:00:00.000Z") })])

    const result = await new PresenceService(new TestPresenceSyncProvider()).getHistory({
      workspaceId: "ws-1",
      userId: "user-1",
      from: new Date("2026-04-22T09:00:00.000Z"),
      to: new Date("2026-04-22T12:00:00.000Z"),
      limit: 100,
    })

    expect(result.dailyStats[0]).toEqual(
      expect.objectContaining({ status: "OFFLINE", onlineMinutes: 60, offlineMinutes: 120 })
    )
  })
})
