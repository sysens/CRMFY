export interface WorkspaceSummary {
  id: string
  name: string
  isPaid: boolean
  trialEndsAt: string | null
}

export interface User {
  id: string
  email: string
  name: string | null
  isAdmin: boolean
  createdAt: string
  memberships: { workspace: WorkspaceSummary }[]
}

export interface CreationResult {
  success: boolean
  magicLink?: string
  warning?: string
}

export interface DeleteModalState {
  open: boolean
  user: User | null
}
