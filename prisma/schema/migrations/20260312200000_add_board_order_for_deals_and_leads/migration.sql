ALTER TABLE "Deal"
ADD COLUMN "boardOrder" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "Lead"
ADD COLUMN "boardOrder" INTEGER NOT NULL DEFAULT 0;

WITH ranked_deals AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY "workspaceId", "stageId"
      ORDER BY "stageChangedAt" DESC, "createdAt" DESC, id DESC
    ) - 1 AS new_board_order
  FROM "Deal"
  WHERE "deletedAt" IS NULL
)
UPDATE "Deal" AS d
SET "boardOrder" = ranked_deals.new_board_order
FROM ranked_deals
WHERE d.id = ranked_deals.id;

WITH ranked_leads AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY "workspaceId", status
      ORDER BY "createdAt" DESC, id DESC
    ) - 1 AS new_board_order
  FROM "Lead"
  WHERE "deletedAt" IS NULL
)
UPDATE "Lead" AS l
SET "boardOrder" = ranked_leads.new_board_order
FROM ranked_leads
WHERE l.id = ranked_leads.id;

CREATE INDEX "Deal_workspaceId_stageId_boardOrder_idx"
ON "Deal"("workspaceId", "stageId", "boardOrder");

CREATE INDEX "Lead_workspaceId_status_boardOrder_idx"
ON "Lead"("workspaceId", "status", "boardOrder");
