export type TaskBucket =
  | "overdue"
  | "today"
  | "tomorrow"
  | "next_week"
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
    contact?: { id: string; name: string | null; phone?: string | null; email?: string | null } | null
    deal?: { id: string; title: string } | null
    owner?: { id: string; name: string | null } | null
    assignees?: { id: string; name: string | null }[]
    reminderAt?: string | null
    reminderSent?: boolean
  }

export interface TaskColumn {
  id: TaskBucket
  title: string
  accentColor: string
  headerTextColor: string
  tasks: Task[]
}
