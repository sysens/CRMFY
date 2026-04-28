-- CRMFY employee-alert collaboration primitives
-- Non-destructive migration:
-- - no DROP TABLE
-- - no DROP COLUMN
-- - no TRUNCATE
-- - no DELETE

ALTER TABLE "User"
ADD COLUMN IF NOT EXISTS "phone" TEXT;

CREATE TABLE IF NOT EXISTS "InternalFeedPost" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "dealId" TEXT,
  "contactId" TEXT,
  "leadId" TEXT,
  "entityType" TEXT,
  "entityId" TEXT,
  "authorUserId" TEXT,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "importance" TEXT NOT NULL DEFAULT 'notification',
  "source" TEXT NOT NULL DEFAULT 'automation',
  "metadataJson" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InternalFeedPost_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "InternalFeedPostRecipient" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "postId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "isRead" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InternalFeedPostRecipient_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "InternalChat" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "dealId" TEXT,
  "contactId" TEXT,
  "leadId" TEXT,
  "entityType" TEXT,
  "entityId" TEXT,
  "title" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'group',
  "createdByUserId" TEXT,
  "source" TEXT NOT NULL DEFAULT 'automation',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InternalChat_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "InternalChatMember" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "chatId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "role" TEXT NOT NULL DEFAULT 'member',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InternalChatMember_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "InternalChatMessage" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "chatId" TEXT NOT NULL,
  "senderUserId" TEXT,
  "body" TEXT NOT NULL,
  "source" TEXT NOT NULL DEFAULT 'automation',
  "metadataJson" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InternalChatMessage_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "InternalFeedPost_workspaceId_id_key"
ON "InternalFeedPost"("workspaceId", "id");

CREATE INDEX IF NOT EXISTS "InternalFeedPost_workspaceId_createdAt_idx"
ON "InternalFeedPost"("workspaceId", "createdAt");

CREATE INDEX IF NOT EXISTS "InternalFeedPost_workspaceId_dealId_idx"
ON "InternalFeedPost"("workspaceId", "dealId");

CREATE INDEX IF NOT EXISTS "InternalFeedPost_workspaceId_contactId_idx"
ON "InternalFeedPost"("workspaceId", "contactId");

CREATE INDEX IF NOT EXISTS "InternalFeedPost_workspaceId_leadId_idx"
ON "InternalFeedPost"("workspaceId", "leadId");

CREATE INDEX IF NOT EXISTS "InternalFeedPost_authorUserId_idx"
ON "InternalFeedPost"("authorUserId");

CREATE UNIQUE INDEX IF NOT EXISTS "InternalFeedPostRecipient_workspaceId_postId_userId_key"
ON "InternalFeedPostRecipient"("workspaceId", "postId", "userId");

CREATE INDEX IF NOT EXISTS "InternalFeedPostRecipient_workspaceId_userId_idx"
ON "InternalFeedPostRecipient"("workspaceId", "userId");

CREATE INDEX IF NOT EXISTS "InternalFeedPostRecipient_workspaceId_postId_idx"
ON "InternalFeedPostRecipient"("workspaceId", "postId");

CREATE UNIQUE INDEX IF NOT EXISTS "InternalChat_workspaceId_id_key"
ON "InternalChat"("workspaceId", "id");

CREATE INDEX IF NOT EXISTS "InternalChat_workspaceId_createdAt_idx"
ON "InternalChat"("workspaceId", "createdAt");

CREATE INDEX IF NOT EXISTS "InternalChat_workspaceId_dealId_idx"
ON "InternalChat"("workspaceId", "dealId");

CREATE INDEX IF NOT EXISTS "InternalChat_workspaceId_contactId_idx"
ON "InternalChat"("workspaceId", "contactId");

CREATE INDEX IF NOT EXISTS "InternalChat_workspaceId_leadId_idx"
ON "InternalChat"("workspaceId", "leadId");

CREATE INDEX IF NOT EXISTS "InternalChat_createdByUserId_idx"
ON "InternalChat"("createdByUserId");

CREATE UNIQUE INDEX IF NOT EXISTS "InternalChatMember_workspaceId_chatId_userId_key"
ON "InternalChatMember"("workspaceId", "chatId", "userId");

CREATE INDEX IF NOT EXISTS "InternalChatMember_workspaceId_userId_idx"
ON "InternalChatMember"("workspaceId", "userId");

CREATE INDEX IF NOT EXISTS "InternalChatMember_workspaceId_chatId_idx"
ON "InternalChatMember"("workspaceId", "chatId");

CREATE INDEX IF NOT EXISTS "InternalChatMessage_workspaceId_chatId_createdAt_idx"
ON "InternalChatMessage"("workspaceId", "chatId", "createdAt");

CREATE INDEX IF NOT EXISTS "InternalChatMessage_workspaceId_senderUserId_idx"
ON "InternalChatMessage"("workspaceId", "senderUserId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'InternalFeedPost_workspaceId_fkey') THEN
    ALTER TABLE "InternalFeedPost"
    ADD CONSTRAINT "InternalFeedPost_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'InternalFeedPost_authorUserId_fkey') THEN
    ALTER TABLE "InternalFeedPost"
    ADD CONSTRAINT "InternalFeedPost_authorUserId_fkey"
    FOREIGN KEY ("authorUserId") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'InternalFeedPost_workspaceId_dealId_fkey') THEN
    ALTER TABLE "InternalFeedPost"
    ADD CONSTRAINT "InternalFeedPost_workspaceId_dealId_fkey"
    FOREIGN KEY ("workspaceId", "dealId") REFERENCES "Deal"("workspaceId", "id")
    ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'InternalFeedPost_workspaceId_contactId_fkey') THEN
    ALTER TABLE "InternalFeedPost"
    ADD CONSTRAINT "InternalFeedPost_workspaceId_contactId_fkey"
    FOREIGN KEY ("workspaceId", "contactId") REFERENCES "Contact"("workspaceId", "id")
    ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'InternalFeedPost_workspaceId_leadId_fkey') THEN
    ALTER TABLE "InternalFeedPost"
    ADD CONSTRAINT "InternalFeedPost_workspaceId_leadId_fkey"
    FOREIGN KEY ("workspaceId", "leadId") REFERENCES "Lead"("workspaceId", "id")
    ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'InternalFeedPostRecipient_workspaceId_fkey') THEN
    ALTER TABLE "InternalFeedPostRecipient"
    ADD CONSTRAINT "InternalFeedPostRecipient_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'InternalFeedPostRecipient_workspaceId_postId_fkey') THEN
    ALTER TABLE "InternalFeedPostRecipient"
    ADD CONSTRAINT "InternalFeedPostRecipient_workspaceId_postId_fkey"
    FOREIGN KEY ("workspaceId", "postId") REFERENCES "InternalFeedPost"("workspaceId", "id")
    ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'InternalFeedPostRecipient_userId_fkey') THEN
    ALTER TABLE "InternalFeedPostRecipient"
    ADD CONSTRAINT "InternalFeedPostRecipient_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'InternalChat_workspaceId_fkey') THEN
    ALTER TABLE "InternalChat"
    ADD CONSTRAINT "InternalChat_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'InternalChat_createdByUserId_fkey') THEN
    ALTER TABLE "InternalChat"
    ADD CONSTRAINT "InternalChat_createdByUserId_fkey"
    FOREIGN KEY ("createdByUserId") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'InternalChat_workspaceId_dealId_fkey') THEN
    ALTER TABLE "InternalChat"
    ADD CONSTRAINT "InternalChat_workspaceId_dealId_fkey"
    FOREIGN KEY ("workspaceId", "dealId") REFERENCES "Deal"("workspaceId", "id")
    ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'InternalChat_workspaceId_contactId_fkey') THEN
    ALTER TABLE "InternalChat"
    ADD CONSTRAINT "InternalChat_workspaceId_contactId_fkey"
    FOREIGN KEY ("workspaceId", "contactId") REFERENCES "Contact"("workspaceId", "id")
    ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'InternalChat_workspaceId_leadId_fkey') THEN
    ALTER TABLE "InternalChat"
    ADD CONSTRAINT "InternalChat_workspaceId_leadId_fkey"
    FOREIGN KEY ("workspaceId", "leadId") REFERENCES "Lead"("workspaceId", "id")
    ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'InternalChatMember_workspaceId_fkey') THEN
    ALTER TABLE "InternalChatMember"
    ADD CONSTRAINT "InternalChatMember_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'InternalChatMember_workspaceId_chatId_fkey') THEN
    ALTER TABLE "InternalChatMember"
    ADD CONSTRAINT "InternalChatMember_workspaceId_chatId_fkey"
    FOREIGN KEY ("workspaceId", "chatId") REFERENCES "InternalChat"("workspaceId", "id")
    ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'InternalChatMember_userId_fkey') THEN
    ALTER TABLE "InternalChatMember"
    ADD CONSTRAINT "InternalChatMember_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'InternalChatMessage_workspaceId_fkey') THEN
    ALTER TABLE "InternalChatMessage"
    ADD CONSTRAINT "InternalChatMessage_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'InternalChatMessage_workspaceId_chatId_fkey') THEN
    ALTER TABLE "InternalChatMessage"
    ADD CONSTRAINT "InternalChatMessage_workspaceId_chatId_fkey"
    FOREIGN KEY ("workspaceId", "chatId") REFERENCES "InternalChat"("workspaceId", "id")
    ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'InternalChatMessage_senderUserId_fkey') THEN
    ALTER TABLE "InternalChatMessage"
    ADD CONSTRAINT "InternalChatMessage_senderUserId_fkey"
    FOREIGN KEY ("senderUserId") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
