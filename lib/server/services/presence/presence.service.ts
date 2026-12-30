import { logger } from "@/lib/server/logger"
import { startOfZonedDay } from "@/lib/server/services/analytics/time-zone"
import * as repository from "./presence.repository"
import { resolveLivePresence } from "./presence.types"
import type {
  PresenceAction,
  PresenceCurrentState,
  PresenceDailyAggregate,
  PresenceHistoryFilters,
  PresenceHistoryResult,
  PresenceRecord,
  PresenceStatus,
  PresenceSyncProvider,
  PresenceTimelineRecord,
  PresenceUpdateInput,
} from "./presence.types"

/** Xodim shuncha vaqt ko'rinmasa (brauzer yopiq), sessiya oxirgi ko'rilgan vaqtda avtomatik yopiladi */
export const STALE_PRESENCE_SESSION_MS = 4 * 60 * 60 * 1000

type TimeZoneResolver = (workspaceId: string) => Promise<string>

const defaultTimeZoneResolver: TimeZoneResolver = async (workspaceId) => {
  const { getWorkspaceTimeZone } = await import("@/lib/server/services/analytics/workspace-time-zone")
  return getWorkspaceTimeZone(workspaceId)
}

function minutesBetween(from: Date, to: Date): number {
  return Math.max(0, Math.round((to.getTime() - from.getTime()) / 60000))
}

/**
 * `totalMinutesToday` yozuv oxirgi yangilangan mahalliy kunga tegishli —
 * kun almashgan bo'lsa (workspace timezone'ida) bugungi qiymat 0.
 */
function minutesForToday(
  presence: Pick<PresenceRecord, "totalMinutesToday" | "updatedAt"> | null,
  todayStart: Date
): number {
  if (!presence) return 0
  return presence.updatedAt.getTime() < todayStart.getTime() ? 0 : presence.totalMinutesToday
}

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
    private readonly leadBacklogDrain: LeadBacklogDrain = defaultLeadBacklogDrain,
    private readonly resolveTimeZone: TimeZoneResolver = defaultTimeZoneResolver
  ) {}

  /**
   * `updatedAt` ochiq sessiyada oxirgi ko'rilgan vaqt (`recordHeartbeat`). Xodim uzoq vaqt
   * ko'rinmasa, sessiya aynan o'sha paytda yopiladi — ishlangan soatlar saqlanadi, soxtasi qo'shilmaydi.
   */
  private async autoClockOutIfStale(
    presence: PresenceRecord | null,
    now: Date,
    timeZone: string
  ): Promise<PresenceRecord | null> {
    if (!presence || presence.status === "OFFLINE") return presence
    if (now.getTime() - presence.updatedAt.getTime() < STALE_PRESENCE_SESSION_MS) return presence

    const closedAt = presence.updatedAt
    const closedDayStart = startOfZonedDay(closedAt, timeZone)
    const sessionStart = presence.clockedInAt
      ? new Date(Math.max(presence.clockedInAt.getTime(), closedDayStart.getTime()))
      : null
    const totalMinutes =
      minutesForToday(presence, closedDayStart) + (sessionStart ? minutesBetween(sessionStart, closedAt) : 0)

    const closed = {
      status: "OFFLINE" as const,
      clockedOutAt: closedAt,
      totalMinutesToday: totalMinutes,
      // Jami daqiqalar yopilgan kunga tegishli bo'lib qolishi uchun
      updatedAt: closedAt,
    }
    if (!(await repository.updateUnchangedPresence(presence, closed))) {
      return repository.findCurrentPresence(presence.workspaceId, presence.userId)
    }

    await repository.createPresenceLog({
      workspaceId: presence.workspaceId,
      userId: presence.userId,
      action: "CLOCK_OUT",
      timestamp: closedAt,
      ipAddress: null,
      userAgent: null,
      metadata: { auto: true, reason: "stale_session" },
    })

    await this.syncProvider.setOffline({ workspaceId: presence.workspaceId, userId: presence.userId })

    logger.info({
      type: "business_event",
      event: "presence_auto_clock_out",
      userId: presence.userId,
      workspaceId: presence.workspaceId,
    })

    return { ...presence, ...closed }
  }

  /** Header so'rovi — xodim hali shu yerda ekanining belgisi. */
  private async recordHeartbeat(
    presence: PresenceRecord | null,
    now: Date,
    todayStart: Date
  ): Promise<PresenceRecord | null> {
    if (!presence || presence.status === "OFFLINE") return presence

    // `totalMinutesToday` updatedAt kuniga tegishli: kun almashgan bo'lsa, u ham noldan boshlanadi
    const seen = { updatedAt: now, totalMinutesToday: minutesForToday(presence, todayStart) }
    return (await repository.updateUnchangedPresence(presence, seen))
      ? { ...presence, ...seen }
      : repository.findCurrentPresence(presence.workspaceId, presence.userId)
  }

  /** Worker: brauzerini yopib, ishdan chiqishni bosmagan xodimlarning sessiyalarini yopadi. */
  async closeStaleSessions(now: Date = new Date()): Promise<number> {
    const stale = await repository.listStalePresences(new Date(now.getTime() - STALE_PRESENCE_SESSION_MS))
    for (const presence of stale) {
      await this.autoClockOutIfStale(presence, now, await this.resolveTimeZone(presence.workspaceId))
    }
    return stale.length
  }

  async getCurrentState(workspaceId: string, userId: string, now: Date = new Date()): Promise<PresenceCurrentState> {
    const timeZone = await this.resolveTimeZone(workspaceId)
    const todayStart = startOfZonedDay(now, timeZone)
    const presence = await this.recordHeartbeat(
      await this.autoClockOutIfStale(await repository.findCurrentPresence(workspaceId, userId), now, timeZone),
      now,
      todayStart
    )
    return {
      status: presence?.status ?? "OFFLINE",
      clockedInAt: presence?.clockedInAt ?? null,
      clockedOutAt: presence?.clockedOutAt ?? null,
      totalMinutesToday: minutesForToday(presence, todayStart),
    }
  }

  async update(input: PresenceUpdateInput): Promise<PresenceCurrentState> {
    const now = input.now ?? new Date()
    const timeZone = await this.resolveTimeZone(input.workspaceId)
    const todayStart = startOfZonedDay(now, timeZone)
    const current = await this.autoClockOutIfStale(
      await repository.findCurrentPresence(input.workspaceId, input.userId),
      now,
      timeZone
    )
    const isClockedIn = Boolean(current && current.status !== "OFFLINE" && current.clockedInAt)

    // Takroriy CLOCK_IN: sessiya allaqachon ochiq — boshlanish vaqti saqlanadi.
    // Yopilgan (masalan, avtomatik) sessiyada Pauza/Davom etish: eski tab uni qayta ochib yubormasin.
    // Takroriy CLOCK_OUT ham yozilmaydi: ortiqcha log oylik hisobida kelmaslik va erta ketishni yashirardi.
    const isRepeatedClockIn = input.action === "CLOCK_IN" && isClockedIn && current?.status === "ONLINE"
    const isActionWithoutSession = (!current || current.status === "OFFLINE") && input.action !== "CLOCK_IN"
    if (isRepeatedClockIn || isActionWithoutSession) {
      return {
        status: current?.status ?? "OFFLINE",
        clockedInAt: current?.clockedInAt ?? null,
        clockedOutAt: current?.clockedOutAt ?? null,
        totalMinutesToday: minutesForToday(current, todayStart),
      }
    }
    const effectiveAction: PresenceAction =
      input.action === "CLOCK_IN" && isClockedIn ? "GO_AVAILABLE" : input.action

    let nextStatus: PresenceStatus = "OFFLINE"
    let clockedInAt = current?.clockedInAt ?? null
    let clockedOutAt = current?.clockedOutAt ?? null
    // Kun almashganda (workspace timezone) bugungi hisob noldan boshlanadi
    let totalMinutesToday = minutesForToday(current, todayStart)

    switch (effectiveAction) {
      case "CLOCK_IN":
        nextStatus = "ONLINE"
        clockedInAt = now
        clockedOutAt = null
        break
      case "CLOCK_OUT":
        nextStatus = "OFFLINE"
        if (clockedInAt) {
          clockedOutAt = now
          // Yarim tundan o'tgan sessiyada faqat bugungi qism hisoblanadi
          const sessionStart = new Date(Math.max(clockedInAt.getTime(), todayStart.getTime()))
          totalMinutesToday += minutesBetween(sessionStart, now)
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
      action: effectiveAction,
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
      action: effectiveAction,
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
    const now = new Date()
    const timeZone = await this.resolveTimeZone(filters.workspaceId)
    const todayStart = startOfZonedDay(now, timeZone)
    // "Bugun" — workspace timezone'idagi yarim tundan (server lokal vaqtidan emas)
    const intervalStart = filters.from ?? todayStart
    // Hali kelmagan vaqt "ishda emas" deb qo'shilmaydi
    const intervalEnd = filters.to && filters.to < now ? filters.to : now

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
      const aggregate = createAggregate(minutesForToday(presence, todayStart))
      aggregateMap.set(presence.userId, aggregate)
      const { openUntil } = resolveLivePresence(presence, now)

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

      // Ochiq sessiya faqat oxirgi ko'rilgan vaqtgacha hisoblanadi, qolgani — ishda emas
      const workedUntil = currentStatus !== "OFFLINE" && openUntil < intervalEnd ? openUntil : intervalEnd
      addMinutesToAggregate(aggregate, currentStatus, minutesBetween(cursor, workedUntil))
      addMinutesToAggregate(aggregate, "OFFLINE", minutesBetween(workedUntil > cursor ? workedUntil : cursor, intervalEnd))
    }

    return {
      logs,
      dailyStats: presences.map((presence) => {
        const totalMinutesToday = minutesForToday(presence, todayStart)
        const aggregate = aggregateMap.get(presence.userId) ?? createAggregate(totalMinutesToday)
        return {
          userId: presence.userId,
          user: presence.user,
          status: resolveLivePresence(presence, now).status,
          clockedInAt: presence.clockedInAt,
          totalMinutesToday,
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
