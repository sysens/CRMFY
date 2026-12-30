import { Provider } from "@/lib/shared/prisma-enums"
import { prisma } from "@/lib/server/db"

interface MergeTelegramAccountDuplicatesInput {
  workspaceId: string
  keepChannelAccountId: string
  externalId?: string | null
  phoneNormalized?: string | null
}

async function mergeSingleTelegramAccountDuplicate(
  workspaceId: string,
  keepChannelAccountId: string,
  duplicateChannelAccountId: string
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    // No chats: a login nobody finished. Its members never proved that the phone is theirs, so they
    // must not see the chats of the user who did; their membership goes with the duplicate.
    const chatCount = await tx.conversation.count({
      where: { workspaceId, channelAccountId: duplicateChannelAccountId },
    })
    if (chatCount > 0) {
      await tx.$executeRaw`
        DELETE FROM "ChannelAccountMember" AS member
        WHERE member."workspaceId" = ${workspaceId}
          AND member."channelAccountId" = ${duplicateChannelAccountId}
          AND EXISTS (
            SELECT 1
            FROM "ChannelAccountMember" AS keep_member
            WHERE keep_member."workspaceId" = member."workspaceId"
              AND keep_member."channelAccountId" = ${keepChannelAccountId}
              AND keep_member."userId" = member."userId"
          )
      `

      await tx.$executeRaw`
        UPDATE "ChannelAccountMember" AS member
        SET "channelAccountId" = ${keepChannelAccountId}
        WHERE member."workspaceId" = ${workspaceId}
          AND member."channelAccountId" = ${duplicateChannelAccountId}
      `

      await tx.$executeRaw`
        UPDATE "ChannelAccount" AS keep_account
        SET "userId" = COALESCE(keep_account."userId", duplicate_account."userId")
        FROM "ChannelAccount" AS duplicate_account
        WHERE keep_account."id" = ${keepChannelAccountId}
          AND duplicate_account."id" = ${duplicateChannelAccountId}
      `
    }

    // Files that are not downloaded yet are referenced as tg://<account id>/<file id>.
    await tx.$executeRaw`
      UPDATE "Message"
      SET "mediaUrl" = REPLACE("mediaUrl", ${`tg://${duplicateChannelAccountId}/`}, ${`tg://${keepChannelAccountId}/`})
      WHERE "workspaceId" = ${workspaceId}
        AND "conversationId" IN (
          SELECT "id"
          FROM "Conversation"
          WHERE "workspaceId" = ${workspaceId}
            AND "channelAccountId" = ${duplicateChannelAccountId}
        )
        AND "mediaUrl" LIKE ${`tg://${duplicateChannelAccountId}/%`}
    `

    await tx.$executeRaw`
      UPDATE "Conversation" AS conversation
      SET "channelAccountId" = ${keepChannelAccountId}
      WHERE conversation."workspaceId" = ${workspaceId}
        AND conversation."channelAccountId" = ${duplicateChannelAccountId}
        AND NOT EXISTS (
          SELECT 1
          FROM "Conversation" AS target
          WHERE target."workspaceId" = conversation."workspaceId"
            AND target."channelAccountId" = ${keepChannelAccountId}
            AND target."externalChatId" = conversation."externalChatId"
        )
    `

    await tx.$executeRaw`
      CREATE TEMP TABLE "_TelegramConversationMergeMapRuntime" AS
      SELECT
        source."id" AS source_id,
        target."id" AS target_id,
        source."workspaceId"
      FROM "Conversation" AS source
      INNER JOIN "Conversation" AS target
        ON target."workspaceId" = source."workspaceId"
       AND target."channelAccountId" = ${keepChannelAccountId}
       AND target."externalChatId" = source."externalChatId"
      WHERE source."workspaceId" = ${workspaceId}
        AND source."channelAccountId" = ${duplicateChannelAccountId}
    `

    await tx.$executeRaw`
      UPDATE "Message" AS message
      SET "conversationId" = merge_map.target_id
      FROM "_TelegramConversationMergeMapRuntime" AS merge_map
      WHERE message."workspaceId" = merge_map."workspaceId"
        AND message."conversationId" = merge_map.source_id
    `

    await tx.$executeRaw`
      WITH ranked_messages AS (
        SELECT
          message."id",
          ROW_NUMBER() OVER (
            PARTITION BY message."workspaceId", message."conversationId", message."externalMessageId"
            ORDER BY message."createdAt" ASC, message."id" ASC
          ) AS duplicate_rank
        FROM "Message" AS message
        INNER JOIN "_TelegramConversationMergeMapRuntime" AS merge_map
          ON merge_map."workspaceId" = message."workspaceId"
         AND merge_map.target_id = message."conversationId"
        WHERE message."externalMessageId" IS NOT NULL
      )
      DELETE FROM "Message"
      WHERE "id" IN (
        SELECT "id"
        FROM ranked_messages
        WHERE duplicate_rank > 1
      )
    `

    await tx.$executeRaw`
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
        FROM "_TelegramConversationMergeMapRuntime" AS merge_map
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
      WHERE target."id" = rollup.target_id
    `

    await tx.$executeRaw`
      DELETE FROM "Conversation"
      WHERE "id" IN (
        SELECT source_id
        FROM "_TelegramConversationMergeMapRuntime"
      )
    `

    await tx.$executeRaw`
      DROP TABLE IF EXISTS "_TelegramConversationMergeMapRuntime"
    `

    await tx.$executeRaw`
      DELETE FROM "TelegramSession"
      WHERE "workspaceId" = ${workspaceId}
        AND "channelAccountId" = ${duplicateChannelAccountId}
        AND EXISTS (
          SELECT 1
          FROM "TelegramSession" AS keep_session
          WHERE keep_session."workspaceId" = ${workspaceId}
            AND keep_session."channelAccountId" = ${keepChannelAccountId}
        )
    `

    await tx.$executeRaw`
      UPDATE "TelegramSession"
      SET "channelAccountId" = ${keepChannelAccountId}
      WHERE "workspaceId" = ${workspaceId}
        AND "channelAccountId" = ${duplicateChannelAccountId}
        AND NOT EXISTS (
          SELECT 1
          FROM "TelegramSession" AS keep_session
          WHERE keep_session."workspaceId" = ${workspaceId}
            AND keep_session."channelAccountId" = ${keepChannelAccountId}
        )
    `

    await tx.channelAccount.delete({
      where: {
        id: duplicateChannelAccountId,
      },
    })
  })
}

export async function mergeTelegramChannelAccountDuplicates(
  input: MergeTelegramAccountDuplicatesInput
): Promise<string[]> {
  const { workspaceId, keepChannelAccountId, externalId, phoneNormalized } = input

  const duplicateAccounts = await prisma.channelAccount.findMany({
    where: {
      workspaceId,
      provider: Provider.telegram,
      id: {
        not: keepChannelAccountId,
      },
      OR: [
        ...(externalId
          ? [
              {
                externalId,
              },
            ]
          : []),
        ...(phoneNormalized
          ? [
              {
                telegramSession: {
                  is: {
                    phoneNormalized,
                  },
                },
              },
            ]
          : []),
      ],
    },
    select: {
      id: true,
    },
  })

  const duplicateIds = duplicateAccounts.map((account) => account.id)
  for (const duplicateId of duplicateIds) {
    await mergeSingleTelegramAccountDuplicate(workspaceId, keepChannelAccountId, duplicateId)
  }

  return duplicateIds
}
