import type { EmployeeStatus } from "@prisma/client"

export const PRESENCE_ACTIONS = ["CLOCK_IN", "CLOCK_OUT", "GO_AVAILABLE", "GO_AWAY"] as const

export type PresenceAction = (typeof PRESENCE_ACTIONS)[number]
export type PresenceStatus = EmployeeStatus

export interface PresenceRecord {
  id: string
  workspaceId: string
  userId: string
  status: PresenceStatus
  clockedInAt: Date | null
  clockedOutAt: Date | null
  totalMinutesToday: number
  createdAt: Date
  updatedAt: Date
}

export interface PresenceLogRecord {
  id: string
  workspaceId: string
  userId: string
  action: string
  timestamp: Date
  ipAddress: string | null
  userAgent: string | null
  user: {
    id: string
    name: string | null
    email: string
    avatarUrl: string | null
  }
}

export interface PresenceTimelineRecord {
  userId: string
  action: string
  timestamp: Date
}

export interface PresenceDailyAggregate {
  clockInCount: number
  totalMinutes: number
  firstClockIn: Date | null
  lastAction: string | null
  onlineMinutes: number
  awayMinutes: number
  offlineMinutes: number
  statusTransitions: number
}

export interface PresenceDailyStat {
  userId: string
  user: {
    id: string
    name: string | null
    email: string
    avatarUrl: string | null
  }
  status: PresenceStatus
  clockedInAt: Date | null
  totalMinutesToday: number
  clockInCount: number
  firstClockIn: Date | null
  lastAction: string | null
  onlineMinutes: number
  awayMinutes: number
  offlineMinutes: number
  statusTransitions: number
  intervalStart: Date
  intervalEnd: Date
}

export interface PresenceHistoryResult {
  logs: PresenceLogRecord[]
  dailyStats: PresenceDailyStat[]
}

export interface PresenceCurrentState {
  status: PresenceStatus
  clockedInAt: Date | null
  clockedOutAt: Date | null
  totalMinutesToday: number
}

export interface PresenceUpdateInput {
  workspaceId: string
  userId: string
  action: PresenceAction
  ipAddress: string | null
  userAgent: string | null
  now?: Date
}

export interface PresenceHistoryFilters {
  workspaceId: string
  userId: string | null
  from?: string
  to?: string
  limit: number
}

export interface PresenceSyncProvider {
  setAvailable(input: { workspaceId: string; userId: string }): Promise<void>
  setAway(input: { workspaceId: string; userId: string }): Promise<void>
  setOffline(input: { workspaceId: string; userId: string }): Promise<void>
}
