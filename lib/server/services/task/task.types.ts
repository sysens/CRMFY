import { TaskType } from "@/lib/shared/prisma-enums"

export interface TaskFilters {
  workspaceId: string
  contactId?: string
  dealId?: string
  leadId?: string
  ownerId?: string
  isDone?: boolean
  preset?: "overdue" | "today" | "tomorrow" | "next_week" | "all_buckets"
  from?: Date
  to?: Date
  tzOffsetMinutes?: number
  limit?: number
}

export interface TaskCreateInput {
  workspaceId: string
  type: TaskType
  title?: string
  description?: string
  dueAt: Date
  contactId?: string
  dealId?: string
  leadId?: string
  ownerId: string
  assigneeIds?: string[]
  reminderAt?: Date | null
}

export interface TaskUpdateInput {
  type?: TaskType
  title?: string
  description?: string
  dueAt?: Date
  contactId?: string | null
  dealId?: string | null
  leadId?: string | null
  ownerId?: string
  assigneeIds?: string[]
  reminderAt?: Date | null
  isDone?: boolean
}

export interface TaskDateWindow {
  gte?: Date
  gt?: Date
  lte?: Date
  lt?: Date
}

export interface TaskIdInFilter {
  in: string[]
}

export interface TaskWhereClause {
  workspaceId?: string
  deletedAt?: null | { not: null }
  contactId?: string
  dealId?: string
  leadId?: string
  ownerId?: string
  isDone?: boolean
  reminderSent?: boolean
  dueAt?: TaskDateWindow
  reminderAt?: { lte: Date }
  id?: TaskIdInFilter
}

export interface TaskRelationReference {
  id: string
}

export interface TaskAssigneesMutation {
  connect?: TaskRelationReference[]
  set?: TaskRelationReference[]
}

export interface TaskCreateMutationData {
  workspaceId: string
  type: TaskType
  title?: string
  description?: string
  dueAt: Date
  contactId?: string
  dealId?: string
  leadId?: string
  ownerId: string
  reminderAt?: Date | null
  assignees?: TaskAssigneesMutation
}

export interface TaskUpdateMutationData {
  type?: TaskType
  title?: string
  description?: string
  dueAt?: Date
  contactId?: string | null
  dealId?: string | null
  leadId?: string | null
  ownerId?: string
  reminderAt?: Date | null
  assignees?: TaskAssigneesMutation
  isDone?: boolean
  doneAt?: Date | null
}

export interface TaskAssignmentNotificationInput {
  workspaceId: string
  taskId: string
  title: string
  userIds: string[]
}
