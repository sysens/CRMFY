export interface NoteRecord {
  id: string
  workspaceId: string
  authorId: string
  body: string
  contactId: string | null
  dealId: string | null
  leadId: string | null
  createdAt: Date
  updatedAt: Date
}

export interface NoteFilters {
  workspaceId: string
  contactId?: string
  dealId?: string
  leadId?: string
}

export interface NoteCreateInput {
  workspaceId: string
  authorId: string
  body: string
  contactId?: string
  dealId?: string
  leadId?: string
}

export interface NoteUpdateInput {
  body?: string
}

export interface NoteUpdateMutationData {
  body?: string
}

export interface NoteWithAuthor extends NoteRecord {
  author: {
    id: string
    name: string | null
    email: string
    avatarUrl: string | null
  }
}
