import { logger } from "@/lib/server/logger"
import * as repository from "./presence.repository"
import type {
  PresenceAction,
  PresenceCurrentState,
  PresenceDailyAggregate,
  PresenceHistoryFilters,
  PresenceHistoryResult,
  PresenceStatus,
  PresenceSyncProvider,
  PresenceTimelineRecord,
  PresenceUpdateInput,
} from "./presence.types"

class NullPresenceSyncProvider implements PresenceSyncProvider {
  async setAvailable(): Promise<void> {}
  async setAway(): Promise<void> {}
  async setOffline(): Promise<void> {}
}

interface LeadBacklogDrainInput {
  workspaceId: string
  limit: number
  source: "automation" | "manual_repair" | "presence_online" | "worker_interval"
}

interface LeadBacklogDrain {
  drain(input: LeadBacklogDrainInput): Promise<void>
}

const defaultLeadBacklogDrain: LeadBacklogDrain = {
  async drain(input: LeadBacklogDrainInput): Promise<void> {
    const { drainUnassignedLeads } = await import("../lead-distribution.service")
    await drainUnassignedLeads(input)
  },
}

function resolveStatusFromAction(action: string | null | undefined): PresenceStatus {
  switch (action) {
    case "CLOCK_IN":
    case "GO_AVAILABLE":
      return "ONLINE"
    case "GO_AWAY":
      return "AWAY"
    case "CLOCK_OUT":
    default:
      return "OFFLINE"
  }
}

function createAggregate(totalMinutesToday: number): PresenceDailyAggregate {
  return {
    clockInCount: 0,
    totalMinutes: totalMinutesToday,
    firstClockIn: null,
    lastAction: null,
    onlineMinutes: 0,
    awayMinutes: 0,
    offlineMinutes: 0,
    statusTransitions: 0,
  }
}

function addMinutesToAggregate(
  aggregate: PresenceDailyAggregate,
  status: PresenceStatus,
  minutes: number
): void {
  if (minutes <= 0) {
    return
  }

  if (status === "ONLINE") {
    aggregate.onlineMinutes += minutes
    return
  }

  if (status === "AWAY") {
    aggregate.awayMinutes += minutes
    return
  }

  aggregate.offlineMinutes += minutes
}

function buildUserTimelineMap(logs: PresenceTimelineRecord[]): Map<string, PresenceTimelineRecord[]> {
  const map = new Map<string, PresenceTimelineRecord[]>()

  for (const log of logs) {
    const current = map.get(log.userId)
    if (current) {
      current.push(log)
      continue
    }
    map.set(log.userId, [log])
  }

  return map
}

export class PresenceService {
  constructor(
    private readonly syncProvider: PresenceSyncProvider = new NullPresenceSyncProvider(),
    private readonly leadBacklogDrain: LeadBacklogDrain = defaultLeadBacklogDrain
  ) {}

  async getCurrentState(workspaceId: string, userId: string): Promise<PresenceCurrentState> {
    const presence = await repository.findCurrentPresence(workspaceId, userId)
    return {
      status: presence?.status ?? "OFFLINE",
      clockedInAt: presence?.clockedInAt ?? null,
      clockedOutAt: presence?.clockedOutAt ?? null,
      totalMinutesToday: presence?.totalMinutesToday ?? 0,
    }
  }

  async update(input: PresenceUpdateInput): Promise<PresenceCurrentState> {
    const now = input.now ?? new Date()
    const current = await repository.findCurrentPresence(input.workspaceId, input.userId)

    let nextStatus: PresenceStatus = "OFFLINE"
    let clockedInAt = current?.clockedInAt ?? null
    let clockedOutAt = current?.clockedOutAt ?? null
    let totalMinutesToday = current?.totalMinutesToday ?? 0

    switch (input.action) {
      case "CLOCK_IN":
        nextStatus = "ONLINE"
        clockedInAt = now
        clockedOutAt = null
        break
      case "CLOCK_OUT":
        nextStatus = "OFFLINE"
        clockedOutAt = now
        if (clockedInAt) {
          const sessionMinutes = Math.max(0, Math.round((now.getTime() - clockedInAt.getTime()) / 60000))
          totalMinutesToday += sessionMinutes
        }
        break
      case "GO_AVAILABLE":
        nextStatus = "ONLINE"
        break
      case "GO_AWAY":
        nextStatus = "AWAY"
        break
    }

    const updated = await repository.upsertPresence({
      workspaceId: input.workspaceId,
      userId: input.userId,
      status: nextStatus,
      clockedInAt,
      clockedOutAt,
      totalMinutesToday,
      updatedAt: now,
    })

    await repository.createPresenceLog({
      workspaceId: input.workspaceId,
      userId: input.userId,
      action: input.action,
      timestamp: now,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
    })

    if (nextStatus === "ONLINE") {
      await this.syncProvider.setAvailable({ workspaceId: input.workspaceId, userId: input.userId })
    } else if (nextStatus === "AWAY") {
      await this.syncProvider.setAway({ workspaceId: input.workspaceId, userId: input.userId })
    } else {
      await this.syncProvider.setOffline({ workspaceId: input.workspaceId, userId: input.userId })
    }

    logger.info({
      type: "business_event",
      event: "presence_updated",
      userId: input.userId,
      workspaceId: input.workspaceId,
      action: input.action,
      newStatus: nextStatus,
    })

    if (nextStatus === "ONLINE") {
      void this.leadBacklogDrain.drain({
        workspaceId: input.workspaceId,
        limit: 50,
        source: "presence_online",
      }).catch((err) => {
        logger.warn(
          { err, workspaceId: input.workspaceId, userId: input.userId },
          "[lead-distribution] Backlog drain after presence update failed"
        )
      })
    }

    return {
      status: updated.status,
      clockedInAt: updated.clockedInAt,
      clockedOutAt: updated.clockedOutAt,
      totalMinutesToday: updated.totalMinutesToday,
    }
  }

  async getHistory(filters: PresenceHistoryFilters): Promise<PresenceHistoryResult> {
    const intervalStart = filters.from ? new Date(filters.from) : new Date(new Date().setHours(0, 0, 0, 0))
    const intervalEnd = filters.to ? new Date(filters.to) : new Date()

    const [logs, presences, intervalLogs, priorLogs] = await Promise.all([
      repository.listPresenceLogs(filters),
      repository.listCurrentPresences(filters.workspaceId, filters.userId),
      repository.listIntervalLogs({
        workspaceId: filters.workspaceId,
        userId: filters.userId,
        intervalStart,
        intervalEnd,
      }),
      repository.listPriorLogs({
        workspaceId: filters.workspaceId,
        userId: filters.userId,
        intervalStart,
      }),
    ])

    const priorStatusMap = new Map<string, PresenceStatus>()
    for (const log of priorLogs) {
      priorStatusMap.set(log.userId, resolveStatusFromAction(log.action))
    }

    const userLogsMap = buildUserTimelineMap(intervalLogs)
    const aggregateMap = new Map<string, PresenceDailyAggregate>()

    for (const presence of presences) {
      const aggregate = createAggregate(presence.totalMinutesToday)
      aggregateMap.set(presence.userId, aggregate)

      const userLogs = userLogsMap.get(presence.userId) ?? []
      let currentStatus = priorStatusMap.get(presence.userId) ?? "OFFLINE"
      let cursor = intervalStart

      for (const log of userLogs) {
        const diffMinutes = Math.max(0, Math.round((log.timestamp.getTime() - cursor.getTime()) / 60000))
        addMinutesToAggregate(aggregate, currentStatus, diffMinutes)

        const nextStatus = resolveStatusFromAction(log.action)
        if (log.action === "CLOCK_IN") {
          aggregate.clockInCount += 1
          if (!aggregate.firstClockIn) {
            aggregate.firstClockIn = log.timestamp
          }
        }
        if (nextStatus !== currentStatus) {
          aggregate.statusTransitions += 1
        }

        aggregate.lastAction = log.action
        currentStatus = nextStatus
        cursor = log.timestamp
      }

      const remainingMinutes = Math.max(0, Math.round((intervalEnd.getTime() - cursor.getTime()) / 60000))
      addMinutesToAggregate(aggregate, currentStatus, remainingMinutes)
    }

    return {
      logs,
      dailyStats: presences.map((presence) => {
        const aggregate = aggregateMap.get(presence.userId) ?? createAggregate(presence.totalMinutesToday)
        return {
          userId: presence.userId,
          user: presence.user,
          status: presence.status,
          clockedInAt: presence.clockedInAt,
          totalMinutesToday: presence.totalMinutesToday,
          clockInCount: aggregate.clockInCount,
          firstClockIn: aggregate.firstClockIn,
          lastAction: aggregate.lastAction,
          onlineMinutes: aggregate.onlineMinutes,
          awayMinutes: aggregate.awayMinutes,
          offlineMinutes: aggregate.offlineMinutes,
          statusTransitions: aggregate.statusTransitions,
          intervalStart,
          intervalEnd,
        }
      }),
    }
  }
}

export const presenceService = new PresenceService()
