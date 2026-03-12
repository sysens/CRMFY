CREATE TEMP TABLE "_ChannelAccountDuplicateMap" AS
WITH ranked_accounts AS (
  SELECT
    id,
    "workspaceId",
    provider,
    "externalId",
    FIRST_VALUE(id) OVER (
      PARTITION BY "workspaceId", provider, "externalId"
      ORDER BY "createdAt" DESC, id DESC
    ) AS keep_id,
    ROW_NUMBER() OVER (
      PARTITION BY "workspaceId", provider, "externalId"
      ORDER BY "createdAt" DESC, id DESC
    ) AS duplicate_rank
  FROM "ChannelAccount"
  WHERE "externalId" IS NOT NULL
)
SELECT
  id AS duplicate_id,
  "workspaceId",
  keep_id
FROM ranked_accounts
WHERE duplicate_rank > 1;

UPDATE "Conversation" AS conversation
SET "channelAccountId" = mapping.keep_id
FROM "_ChannelAccountDuplicateMap" AS mapping
WHERE conversation."workspaceId" = mapping."workspaceId"
  AND conversation."channelAccountId" = mapping.duplicate_id
  AND NOT EXISTS (
    SELECT 1
    FROM "Conversation" AS target
    WHERE target."workspaceId" = conversation."workspaceId"
      AND target."channelAccountId" = mapping.keep_id
      AND target."externalChatId" = conversation."externalChatId"
  );

CREATE TEMP TABLE "_ConversationMergeMap" AS
SELECT
  source.id AS source_id,
  target.id AS target_id,
  source."workspaceId"
FROM "Conversation" AS source
INNER JOIN "_ChannelAccountDuplicateMap" AS mapping
  ON mapping."workspaceId" = source."workspaceId"
  AND mapping.duplicate_id = source."channelAccountId"
INNER JOIN "Conversation" AS target
  ON target."workspaceId" = source."workspaceId"
  AND target."channelAccountId" = mapping.keep_id
  AND target."externalChatId" = source."externalChatId";

UPDATE "Message" AS message
SET "conversationId" = merge_map.target_id
FROM "_ConversationMergeMap" AS merge_map
WHERE message."workspaceId" = merge_map."workspaceId"
  AND message."conversationId" = merge_map.source_id;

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
  FROM "_ConversationMergeMap" AS merge_map
  INNER JOIN "Conversation" AS source
    ON source.id = merge_map.source_id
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
WHERE target.id = rollup.target_id;

DELETE FROM "Conversation"
WHERE id IN (
  SELECT source_id
  FROM "_ConversationMergeMap"
);

DELETE FROM "TelegramSession" AS session
USING "_ChannelAccountDuplicateMap" AS mapping
INNER JOIN "TelegramSession" AS keep_session
  ON keep_session."channelAccountId" = mapping.keep_id
WHERE session."channelAccountId" = mapping.duplicate_id;

UPDATE "TelegramSession" AS session
SET "channelAccountId" = mapping.keep_id
FROM "_ChannelAccountDuplicateMap" AS mapping
LEFT JOIN "TelegramSession" AS keep_session
  ON keep_session."channelAccountId" = mapping.keep_id
WHERE session."channelAccountId" = mapping.duplicate_id
  AND keep_session.id IS NULL;

DELETE FROM "WhatsAppSession" AS session
USING "_ChannelAccountDuplicateMap" AS mapping
INNER JOIN "WhatsAppSession" AS keep_session
  ON keep_session."channelAccountId" = mapping.keep_id
WHERE session."channelAccountId" = mapping.duplicate_id;

UPDATE "WhatsAppSession" AS session
SET "channelAccountId" = mapping.keep_id
FROM "_ChannelAccountDuplicateMap" AS mapping
LEFT JOIN "WhatsAppSession" AS keep_session
  ON keep_session."channelAccountId" = mapping.keep_id
WHERE session."channelAccountId" = mapping.duplicate_id
  AND keep_session.id IS NULL;

DELETE FROM "ChannelAccount"
WHERE id IN (
  SELECT duplicate_id
  FROM "_ChannelAccountDuplicateMap"
);

CREATE UNIQUE INDEX IF NOT EXISTS "ChannelAccount_workspaceId_provider_externalId_key"
ON "ChannelAccount"("workspaceId", provider, "externalId");

DROP TABLE "_ConversationMergeMap";
DROP TABLE "_ChannelAccountDuplicateMap";
