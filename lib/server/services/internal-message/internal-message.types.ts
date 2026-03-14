export interface InternalMessageFilters {
  workspaceId: string
  contactId?: string
  dealId?: string
}

export interface InternalMessageCreateInput {
  workspaceId: string
  authorId: string
  body: string
  mentions?: string[]
  contactId?: string
  dealId?: string
}

export interface InternalMessageRecord {
  id: string
  workspaceId: string
  authorId: string
  body: string
  mentions: string[]
  contactId: string | null
  dealId: string | null
  createdAt: Date
}

export interface InternalMessageWithAuthor extends InternalMessageRecord {
  author: {
    id: string
    name: string | null
    avatarUrl: string | null
  }
}

export interface MentionNotificationData {
  workspaceId: string
  mentionedUserIds: string[]
  authorId: string
  authorName: string | null
  entityType: "contact" | "deal"
  entityId: string
  entityName: string | null
}
