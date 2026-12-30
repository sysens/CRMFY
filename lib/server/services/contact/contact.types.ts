import type { Provider } from "@/lib/shared/prisma-enums"

export interface ContactRecord {
  id: string
  workspaceId: string
  ownerId: string | null
  leadSourceId: string | null
  serviceTypeId?: string | null
  universityId?: string | null
  facultyId?: string | null
  programId?: string | null
  name: string | null
  email: string | null
  phone: string | null
  avatarUrl?: string | null
  randevuRegistrationNumber?: string | null
  randevuDocumentNumber?: string | null
  randevuPhone?: string | null
  randevuEmail?: string | null
  archivedAt?: Date | null
  deletedAt: Date | null
  createdAt: Date
}

export interface ContactIdentityRecord {
  id: string
  workspaceId: string
  contactId: string
  provider: string
  externalId: string
  username: string | null
  phone: string | null
}

export type ContactIdentityInput = {
  provider: Provider
  externalId: string
  username?: string | null
  phone?: string | null
}

export class IdentityConflictError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "IdentityConflictError"
  }
}

export interface ContactFilters {
  workspaceId: string
  q?: string
  ownerId?: string
  leadSourceId?: string
  includeArchived?: boolean
  page?: number
  limit?: number
  cursor?: string
  canViewAll?: boolean
  userId?: string
}

export interface ContactCreateInput {
  workspaceId: string
  name?: string
  phone?: string
  email?: string
  ownerId?: string
  leadSourceId?: string
  identities?: Array<{
    provider: string
    externalId: string
    username?: string
  }>
  customFields?: Array<{
    fieldId: string
    value: unknown
  }>
}

export interface ContactListResult {
  data: ContactWithDetails[]
  pagination: {
    page: number
    limit: number
    total: number
    totalPages: number
    nextCursor: string | null
    hasMore: boolean
  }
}

export interface ContactWithDetails {
  id: string
  name: string | null
  email: string | null
  phone: string | null
  archivedAt: Date | null
  createdAt: Date
  ownerId: string | null
  leadSourceId: string | null
  workspaceId: string
  owner: { id: string; name: string | null; email: string; avatarUrl: string | null } | null
  leadSource: { id: string; name: string; slug: string } | null
  identities: Array<{
    id: string
    provider: string
    externalId: string
    username: string | null
    phone: string | null
  }>
  customFields?: unknown[]
}

export type CachedContact = ContactWithDetails

export interface ContactCustomFieldValueRow {
  id: string
  entityId: string
  valueString: string | null
  valueNumber: number | null
  valueBool: boolean | null
  valueDate: Date | null
  valueJson: unknown
  fieldId: string
  field: {
    id: string
    key: string
    label: string
    type: string
    optionsJson: unknown
  } | null
}

export interface ContactBulkUpdateInput {
  ownerId?: string | null
  leadSourceId?: string | null
}

export interface ContactExportFilters extends ContactFilters {
  includeCustomFields?: boolean
}

export interface ExportedContact {
  id: string
  name: string | null
  email: string | null
  phone: string | null
  ownerName: string | null
  ownerEmail: string | null
  leadSource: string | null
  createdAt: string
  archivedAt: string | null
}

export interface ContactExportRow {
  id: string
  name: string | null
  email: string | null
  phone: string | null
  archivedAt: Date | null
  createdAt: Date
  owner: {
    id: string
    name: string | null
    email: string
  } | null
  leadSource: {
    id: string
    name: string
  } | null
}

export interface ContactWithMetadata extends ContactWithDetails {
  dealCount: number
  totalDealValue: number
  lastActivityAt: Date | null
  conversationCount: number
}

export interface ContactMetadataRow extends ContactWithDetails {
  _count: {
    deals: number
    conversations: number
  }
  deals: Array<{
    valueCents: number
  }>
}
