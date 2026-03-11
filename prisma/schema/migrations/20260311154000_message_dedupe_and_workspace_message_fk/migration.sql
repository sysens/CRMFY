WITH ranked_messages AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY "workspaceId", "conversationId", "externalMessageId"
      ORDER BY "createdAt" ASC, id ASC
    ) AS duplicate_rank
  FROM "Message"
  WHERE "externalMessageId" IS NOT NULL
)
DELETE FROM "Message"
WHERE id IN (
  SELECT id
  FROM ranked_messages
  WHERE duplicate_rank > 1
);

CREATE UNIQUE INDEX IF NOT EXISTS "Conversation_workspaceId_id_key"
ON "Conversation"("workspaceId", "id");

ALTER TABLE "Message"
DROP CONSTRAINT IF EXISTS "Message_conversationId_fkey";

ALTER TABLE "Message"
ADD CONSTRAINT "Message_workspaceId_conversationId_fkey"
FOREIGN KEY ("workspaceId", "conversationId")
REFERENCES "Conversation"("workspaceId", "id")
ON DELETE CASCADE
ON UPDATE CASCADE;

CREATE UNIQUE INDEX IF NOT EXISTS "Message_workspaceId_conversationId_externalMessageId_key"
ON "Message"("workspaceId", "conversationId", "externalMessageId");
