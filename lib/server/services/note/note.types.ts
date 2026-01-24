import { Note } from "@prisma/client"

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

export interface NoteWithAuthor extends Note {
  author: {
    id: string
    name: string | null
    email: string
    avatarUrl: string | null
  }
}
