-- Additive performance indexes for the hot /api/inbox/unread-count path.
-- These indexes are partial and do not modify or delete existing data.
CREATE INDEX IF NOT EXISTS "Conversation_unread_active_workspace_idx"
ON "Conversation" ("workspaceId", "unreadCount")
WHERE "unreadCount" > 0
  AND "deletedAt" IS NULL
  AND "archivedAt" IS NULL
  AND "blockedAt" IS NULL;

CREATE INDEX IF NOT EXISTS "Conversation_unread_active_assignee_idx"
ON "Conversation" ("workspaceId", "assignedUserId", "unreadCount")
WHERE "unreadCount" > 0
  AND "deletedAt" IS NULL
  AND "archivedAt" IS NULL
  AND "blockedAt" IS NULL;

CREATE INDEX IF NOT EXISTS "Conversation_unread_active_channel_idx"
ON "Conversation" ("workspaceId", "channelAccountId", "unreadCount")
WHERE "unreadCount" > 0
  AND "deletedAt" IS NULL
  AND "archivedAt" IS NULL
  AND "blockedAt" IS NULL;
