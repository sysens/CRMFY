export type TaskBucket =
  | "overdue"
  | "today"
  | "tomorrow"
  | "next_week"
  | "later"
  | `day-${number}`
  | `date-${string}`

export type TaskView = "day" | "week" | "month"

export interface CustomTaskStage {
  id: `date-${string}`
  title: string
  date: string
}

export interface Task {
  id: string
  type: "call" | "meet" | "email" | "message"
  title?: string | null
  description?: string | null
  dueAt: string
  isDone: boolean
  doneAt?: string | null
  ownerId?: string
  sortOrder?: number
  contact?: { id: string; name: string | null; phone?: string | null; email?: string | null } | null
  deal?: { id: string; title: string } | null
  lead?: { id: string; title?: string | null; name?: string | null } | null
  owner?: { id: string; name: string | null } | null
  assignees?: { id: string; name: string | null }[]
  reminderAt?: string | null
  reminderSent?: boolean
}

/** PATCH /api/tasks/:id — faqat o'zgargan maydonlar yuboriladi */
export interface TaskUpdatePayload {
  type?: Task["type"]
  title?: string | null
  description?: string | null
  dueAt?: string
  contactId?: string | null
  dealId?: string | null
  ownerId?: string
  assigneeIds?: string[]
  reminderAt?: string | null
}

/** Vazifalarni egalik bo'yicha filtrlash */
export type TaskOwnershipFilter = "all" | "mine" | "assigned_to_me" | "delegated"

export interface TaskColumn {
  id: TaskBucket
  title: string
  accentColor: string
  headerTextColor: string
  tasks: Task[]
  /** Server limiti sababli hali yuklanmagan vazifalar soni */
  unloadedCount?: number
}
