ALTER TABLE "TelegramSession"
ADD COLUMN IF NOT EXISTS "phoneNormalized" TEXT;

UPDATE "TelegramSession"
SET "phoneNormalized" = NULLIF(REGEXP_REPLACE(COALESCE("phone", ''), '[^0-9]+', '', 'g'), '')
WHERE "phoneNormalized" IS NULL;

CREATE TABLE IF NOT EXISTS "ChannelAccountMember" (
  "workspaceId" TEXT NOT NULL,
  "channelAccountId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "linkedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ChannelAccountMember_pkey" PRIMARY KEY ("workspaceId", "channelAccountId", "userId"),
  CONSTRAINT "ChannelAccountMember_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ChannelAccountMember_workspaceId_channelAccountId_fkey"
    FOREIGN KEY ("workspaceId", "channelAccountId") REFERENCES "ChannelAccount"("workspaceId", "id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ChannelAccountMember_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ChannelAccountMember_linkedByUserId_fkey"
    FOREIGN KEY ("linkedByUserId") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "ChannelAccountMember_workspaceId_channelAccountId_idx"
ON "ChannelAccountMember"("workspaceId", "channelAccountId");

CREATE INDEX IF NOT EXISTS "ChannelAccountMember_workspaceId_userId_idx"
ON "ChannelAccountMember"("workspaceId", "userId");

INSERT INTO "ChannelAccountMember" (
  "workspaceId",
  "channelAccountId",
  "userId",
  "linkedByUserId",
  "createdAt"
)
SELECT
  account."workspaceId",
  account."id",
  account."userId",
  account."userId",
  account."createdAt"
FROM "ChannelAccount" AS account
WHERE account."userId" IS NOT NULL
ON CONFLICT ("workspaceId", "channelAccountId", "userId") DO NOTHING;

CREATE TEMP TABLE "_TelegramPhoneDuplicateMap" AS
WITH ranked_accounts AS (
  SELECT
    account."id",
    account."workspaceId",
    session."phoneNormalized",
    FIRST_VALUE(account."id") OVER (
      PARTITION BY account."workspaceId", session."phoneNormalized"
      ORDER BY
        CASE
          WHEN account."status" IN ('active', 'connected') THEN 0
          WHEN account."status" IN ('pending_2fa', 'pending_code') THEN 1
          ELSE 2
        END,
        CASE
          WHEN session."status" = 'connected' THEN 0
          WHEN session."status" = 'pending_2fa' THEN 1
          WHEN session."status" = 'pending_code' THEN 2
          ELSE 3
        END,
        session."updatedAt" DESC,
        account."createdAt" DESC,
        account."id" DESC
    ) AS keep_id,
    ROW_NUMBER() OVER (
      PARTITION BY account."workspaceId", session."phoneNormalized"
      ORDER BY
        CASE
          WHEN account."status" IN ('active', 'connected') THEN 0
          WHEN account."status" IN ('pending_2fa', 'pending_code') THEN 1
          ELSE 2
        END,
        CASE
          WHEN session."status" = 'connected' THEN 0
          WHEN session."status" = 'pending_2fa' THEN 1
          WHEN session."status" = 'pending_code' THEN 2
          ELSE 3
        END,
        session."updatedAt" DESC,
        account."createdAt" DESC,
        account."id" DESC
    ) AS duplicate_rank
  FROM "ChannelAccount" AS account
  INNER JOIN "TelegramSession" AS session
    ON session."workspaceId" = account."workspaceId"
   AND session."channelAccountId" = account."id"
  WHERE account."provider" = 'telegram'::"Provider"
    AND session."phoneNormalized" IS NOT NULL
)
SELECT
  "id" AS duplicate_id,
  "workspaceId",
  "phoneNormalized",
  keep_id
FROM ranked_accounts
WHERE duplicate_rank > 1;

DELETE FROM "ChannelAccountMember" AS member
USING "_TelegramPhoneDuplicateMap" AS mapping
WHERE member."workspaceId" = mapping."workspaceId"
  AND member."channelAccountId" = mapping.duplicate_id
  AND EXISTS (
    SELECT 1
    FROM "ChannelAccountMember" AS keep_member
    WHERE keep_member."workspaceId" = member."workspaceId"
      AND keep_member."channelAccountId" = mapping.keep_id
      AND keep_member."userId" = member."userId"
  );

UPDATE "ChannelAccountMember" AS member
SET "channelAccountId" = mapping.keep_id
FROM "_TelegramPhoneDuplicateMap" AS mapping
WHERE member."workspaceId" = mapping."workspaceId"
  AND member."channelAccountId" = mapping.duplicate_id;

UPDATE "Conversation" AS conversation
SET "channelAccountId" = mapping.keep_id
FROM "_TelegramPhoneDuplicateMap" AS mapping
WHERE conversation."workspaceId" = mapping."workspaceId"
  AND conversation."channelAccountId" = mapping.duplicate_id
  AND NOT EXISTS (
    SELECT 1
    FROM "Conversation" AS target
    WHERE target."workspaceId" = conversation."workspaceId"
      AND target."channelAccountId" = mapping.keep_id
      AND target."externalChatId" = conversation."externalChatId"
  );

CREATE TEMP TABLE "_TelegramConversationMergeMap" AS
SELECT
  source."id" AS source_id,
  target."id" AS target_id,
  source."workspaceId"
FROM "Conversation" AS source
INNER JOIN "_TelegramPhoneDuplicateMap" AS mapping
  ON mapping."workspaceId" = source."workspaceId"
 AND mapping.duplicate_id = source."channelAccountId"
INNER JOIN "Conversation" AS target
  ON target."workspaceId" = source."workspaceId"
 AND target."channelAccountId" = mapping.keep_id
 AND target."externalChatId" = source."externalChatId";

UPDATE "Message" AS message
SET "conversationId" = merge_map.target_id
FROM "_TelegramConversationMergeMap" AS merge_map
WHERE message."workspaceId" = merge_map."workspaceId"
  AND message."conversationId" = merge_map.source_id;

WITH ranked_messages AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (
      PARTITION BY "workspaceId", "conversationId", "externalMessageId"
      ORDER BY "createdAt" ASC, "id" ASC
    ) AS duplicate_rank
  FROM "Message"
  WHERE "externalMessageId" IS NOT NULL
)
DELETE FROM "Message"
WHERE "id" IN (
  SELECT "id"
  FROM ranked_messages
  WHERE duplicate_rank > 1
);

WITH conversation_rollup AS (
  SELECT
    merge_map.target_id,
    MAX(source."lastMessageAt") AS "lastMessageAt",
    SUM(COALESCE(source."unreadCount", 0)) AS "unreadCount",
    MIN(source."firstResponseAt") AS "firstResponseAt",
    MIN(source."slaBreachAt") AS "slaBreachAt",
    MIN(source."resolvedAt") AS "resolvedAt",
    MAX(source."contactId") FILTER (WHERE source."contactId" IS NOT NULL) AS "contactId",
    MAX(source."dealId") FILTER (WHERE source."dealId" IS NOT NULL) AS "dealId",
    MAX(source."leadId") FILTER (WHERE source."leadId" IS NOT NULL) AS "leadId",
    MAX(source."assignedUserId") FILTER (WHERE source."assignedUserId" IS NOT NULL) AS "assignedUserId",
    MAX(source."archivedAt") FILTER (WHERE source."archivedAt" IS NOT NULL) AS "archivedAt",
    MAX(source."blockedAt") FILTER (WHERE source."blockedAt" IS NOT NULL) AS "blockedAt",
    MAX(source."slaStatus") FILTER (WHERE source."slaStatus" IS NOT NULL) AS "slaStatus"
  FROM "_TelegramConversationMergeMap" AS merge_map
  INNER JOIN "Conversation" AS source
    ON source."id" = merge_map.source_id
  GROUP BY merge_map.target_id
)
UPDATE "Conversation" AS target
SET
  "lastMessageAt" = COALESCE(
    GREATEST(target."lastMessageAt", rollup."lastMessageAt"),
    target."lastMessageAt",
    rollup."lastMessageAt"
  ),
  "unreadCount" = COALESCE(target."unreadCount", 0) + COALESCE(rollup."unreadCount", 0),
  "firstResponseAt" = COALESCE(
    LEAST(target."firstResponseAt", rollup."firstResponseAt"),
    target."firstResponseAt",
    rollup."firstResponseAt"
  ),
  "slaBreachAt" = COALESCE(
    LEAST(target."slaBreachAt", rollup."slaBreachAt"),
    target."slaBreachAt",
    rollup."slaBreachAt"
  ),
  "resolvedAt" = COALESCE(target."resolvedAt", rollup."resolvedAt"),
  "contactId" = COALESCE(target."contactId", rollup."contactId"),
  "dealId" = COALESCE(target."dealId", rollup."dealId"),
  "leadId" = COALESCE(target."leadId", rollup."leadId"),
  "assignedUserId" = COALESCE(target."assignedUserId", rollup."assignedUserId"),
  "archivedAt" = COALESCE(target."archivedAt", rollup."archivedAt"),
  "blockedAt" = COALESCE(target."blockedAt", rollup."blockedAt"),
  "slaStatus" = COALESCE(target."slaStatus", rollup."slaStatus")
FROM conversation_rollup AS rollup
WHERE target."id" = rollup.target_id;

DELETE FROM "Conversation"
WHERE "id" IN (
  SELECT source_id
  FROM "_TelegramConversationMergeMap"
);

DELETE FROM "TelegramSession" AS session
USING "_TelegramPhoneDuplicateMap" AS mapping
INNER JOIN "TelegramSession" AS keep_session
  ON keep_session."workspaceId" = mapping."workspaceId"
 AND keep_session."channelAccountId" = mapping.keep_id
WHERE session."workspaceId" = mapping."workspaceId"
  AND session."channelAccountId" = mapping.duplicate_id;

UPDATE "TelegramSession" AS session
SET "channelAccountId" = mapping.keep_id
FROM "_TelegramPhoneDuplicateMap" AS mapping
LEFT JOIN "TelegramSession" AS keep_session
  ON keep_session."workspaceId" = mapping."workspaceId"
 AND keep_session."channelAccountId" = mapping.keep_id
WHERE session."workspaceId" = mapping."workspaceId"
  AND session."channelAccountId" = mapping.duplicate_id
  AND keep_session."id" IS NULL;

DELETE FROM "ChannelAccount"
WHERE "id" IN (
  SELECT duplicate_id
  FROM "_TelegramPhoneDuplicateMap"
);

CREATE UNIQUE INDEX IF NOT EXISTS "TelegramSession_workspaceId_phoneNormalized_key"
ON "TelegramSession"("workspaceId", "phoneNormalized");

DROP TABLE IF EXISTS "_TelegramConversationMergeMap";
DROP TABLE IF EXISTS "_TelegramPhoneDuplicateMap";
