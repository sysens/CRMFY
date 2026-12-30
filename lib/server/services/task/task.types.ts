import { TaskType } from "@/lib/shared/prisma-enums"

export interface TaskFilters {
  workspaceId: string
  contactId?: string
  dealId?: string
  leadId?: string
  ownerId?: string
  /**
   * tasks:view_all huquqi bo'lmagan foydalanuvchi uchun: faqat u mas'ul
   * (owner) yoki ijrochi (assignee) bo'lgan vazifalar.
   */
  visibleToUserId?: string
  isDone?: boolean
  preset?: "overdue" | "today" | "tomorrow" | "next_week" | "later" | "all_buckets"
  from?: Date
  to?: Date
  /** @deprecated Kun chegaralari endi workspace timezone'ida hisoblanadi */
  tzOffsetMinutes?: number
  limit?: number
  offset?: number
  /** "doneAt" — bajarilgan vazifalar ro'yxati uchun (eng so'nggisi birinchi) */
  orderBy?: "dueAt" | "doneAt"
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
  description?: string | null
  dueAt?: Date
  contactId?: string | null
  dealId?: string | null
  leadId?: string | null
  ownerId?: string
  assigneeIds?: string[]
  reminderAt?: Date | null
  reminderSent?: boolean
  sortOrder?: number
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
  contactId?: string | null
  dealId?: string | null
  leadId?: string | null
  contact?: { deletedAt: null }
  deal?: { deletedAt: null }
  lead?: { deletedAt: null }
  ownerId?: string
  isDone?: boolean
  reminderSent?: boolean
  dueAt?: TaskDateWindow
  reminderAt?: { lte: Date }
  id?: TaskIdInFilter
  assignees?: { some: { id: string } }
  OR?: TaskWhereClause[]
  AND?: TaskWhereClause[]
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
  description?: string | null
  dueAt?: Date
  contactId?: string | null
  dealId?: string | null
  leadId?: string | null
  ownerId?: string
  reminderAt?: Date | null
  reminderSent?: boolean
  sortOrder?: number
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
