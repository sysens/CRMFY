export interface User {
  id: string
  email: string
  name: string | null
  isAdmin: boolean
  createdAt: string
  memberships: {
    workspace: {
      id: string
      name: string
      isPaid: boolean
      trialEndsAt: string | null
    }
  }[]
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
