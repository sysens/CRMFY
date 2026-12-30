import type { WorkspaceRole } from "@/lib/shared/workspace-role"

export type WorkspaceStructureMode =
  | "FLAT"
  | "DEPARTMENT_ONLY"
  | "BRANCH_DEPARTMENT"
  | "CUSTOM"

export interface ApiResponse<T> {
  data?: T
  error?: string
  issues?: Record<string, string[]>
}

export interface PaginatedResponse<T> {
  items: T[]
  total: number
  page: number
  limit: number
  hasMore: boolean
}

export interface User {
  id: string
  email: string
  name: string | null
  avatarUrl: string | null
  isAdmin: boolean
  createdAt: string
  dashboardConfig?: {
    accentColor?: string | null
    backgroundImageUrl?: string | null
    backgroundGalleryImages?: DashboardBackgroundImage[]
  }
}

export interface DashboardBackgroundImage {
  id: string
  name: string
  size: number
  type: "image/jpeg" | "image/png"
  url: string
  uploadedAt: string
}

export interface Workspace {
  id: string
  name: string
  hasBranches: boolean
  structureMode: WorkspaceStructureMode
  autoAssignLeads?: boolean
  createdAt: string
}

export interface WorkspaceMember {
  workspaceId: string
  userId: string
  role: WorkspaceRole
  customRoleId?: string | null
  customRoleName?: string | null
  displayRole?: string
  branchId: string | null
  departmentId?: string | null
  orgUnitId?: string | null
  user?: User
}

export interface Contact {
  id: string
  workspaceId: string
  name: string | null
  email: string | null
  phone: string | null
  company: string | null
  position: string | null
  avatarUrl: string | null
  ownerId: string | null
  owner?: User | null
  tags: string[]
  createdAt: string
  updatedAt: string
}

export interface Deal {
  id: string
  workspaceId: string
  title: string
  valueCents: number | null
  currency: string
  status: "open" | "won" | "lost"
  stageId: string
  pipelineId: string
  orgUnitId?: string | null
  contactId: string | null
  ownerId: string | null
  expectedCloseDate: string | null
  probability: number
  contact?: Contact | null
  owner?: User | null
  stage?: Stage | null
  pipeline?: Pipeline | null
  createdAt: string
  updatedAt: string
}

export interface Lead {
  id: string
  workspaceId: string
  title: string | null
  name: string | null
  email: string | null
  phone: string | null
  status: string
  qualification: string | null
  ownerId: string | null
  orgUnitId?: string | null
  leadSourceId: string | null
  owner?: User | null
  leadSource?: LeadSource | null
  contactId: string | null
  contact?: Contact | null
  createdAt: string
  updatedAt: string
}

export interface Task {
  id: string
  workspaceId: string
  type: string
  title: string
  description: string | null
  dueAt: string | null
  isDone: boolean
  completedAt: string | null
  reminderAt: string | null
  contactId: string | null
  dealId: string | null
  leadId?: string | null
  ownerId: string | null
  orgUnitId?: string | null
  contact?: Pick<Contact, "id" | "name" | "email" | "avatarUrl"> | null
  deal?: Pick<Deal, "id" | "title" | "valueCents" | "currency"> | null
  lead?: Pick<Lead, "id" | "title" | "name"> | null
  owner?: Pick<User, "id" | "name" | "email" | "avatarUrl"> | null
  assignees?: Pick<User, "id" | "name" | "email" | "avatarUrl">[]
  createdAt: string
  updatedAt: string
}

export interface Pipeline {
  id: string
  workspaceId: string
  departmentId?: string | null
  orgUnitId?: string | null
  name: string
  isDefault: boolean
  stages?: Stage[]
  createdAt: string
}

export interface Stage {
  id: string
  pipelineId: string
  name: string
  color: string | null
  order: number
  probability: number
  isWon: boolean
  isLost: boolean
}

export interface LeadSource {
  id: string
  workspaceId: string
  name: string
  type: string | null
  isActive: boolean
}

export interface Conversation {
  id: string
  workspaceId: string
  channelAccountId: string
  externalChatId: string
  orgUnitId?: string | null
  contactId: string | null
  status: "open" | "closed" | "pending"
  lastMessageAt: string | null
  contact?: Contact | null
  channelAccount?: ChannelAccount | null
  messages?: Message[]
}

export interface Message {
  id: string
  conversationId: string
  direction: "inbound" | "outbound"
  text: string | null
  mediaUrl: string | null
  mediaType: string | null
  status: string
  sentAt: string
  deliveredAt: string | null
  readAt: string | null
  senderId: string | null
  sender?: User | null
}

export interface ChannelAccount {
  id: string
  workspaceId: string
  provider: "telegram" | "whatsapp" | "instagram" | "facebook" | "tiktok" | "email"
  name: string
  isActive: boolean
}

export interface Note {
  id: string
  workspaceId: string
  entityType: string
  entityId: string
  content: string
  authorId: string
  author?: User | null
  createdAt: string
  updatedAt: string
}

export interface TimelineEvent {
  id: string
  workspaceId: string
  entityType: string
  entityId: string
  eventType: string
  description: string | null
  metadata: Record<string, unknown> | null
  actorId: string | null
  actor?: User | null
  createdAt: string
}

export interface DashboardStats {
  totalContacts: number
  totalDeals: number
  totalLeads: number
  totalTasks: number
  openDeals: number
  wonDeals: number
  lostDeals: number
  totalRevenue: number
  conversionRate: number
  tasksOverdue: number
  tasksDueToday: number
}

export interface MeResponse {
  user: User
  workspace: Workspace | null
  membership: WorkspaceMember | null
}

export interface ContactsListResponse extends PaginatedResponse<Contact> {}

export interface DealsListResponse extends PaginatedResponse<Deal> {}

export interface LeadsListResponse extends PaginatedResponse<Lead> {}

export interface TasksListResponse {
  tasks?: Task[]
  buckets?: {
    overdue: Task[]
    today: Task[]
    tomorrow: Task[]
    next_week: Task[]
    later: Task[]
  }
}

export interface ConversationsListResponse extends PaginatedResponse<Conversation> {}

export interface SearchResults {
  contacts: Array<Pick<Contact, "id" | "name" | "email" | "phone"> & { rank: number }>
  deals: Array<Pick<Deal, "id" | "title" | "valueCents" | "currency"> & { rank: number }>
  tasks: Array<Pick<Task, "id" | "title" | "dueAt" | "isDone"> & { rank: number }>
  leads: Array<Pick<Lead, "id" | "title" | "name" | "email"> & { rank: number }>
  navigation: Array<{ id: string; title: string; link: string }>
}

export interface UnreadCountResponse {
  totalUnread: number
  byChannel: Record<string, number>
}
