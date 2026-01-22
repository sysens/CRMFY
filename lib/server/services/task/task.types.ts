import { TaskType } from "@prisma/client"

export interface TaskFilters {
  workspaceId: string
  contactId?: string
  dealId?: string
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
  ownerId?: string
  assigneeIds?: string[]
  reminderAt?: Date | null
  isDone?: boolean
}
