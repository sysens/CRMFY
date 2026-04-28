-- CRMFY Bitrix-like automation v1
-- Non-destructive migration:
-- - no DROP TABLE
-- - no DROP COLUMN
-- - no TRUNCATE
-- - no DELETE

ALTER TABLE "AutomationRule"
ADD COLUMN IF NOT EXISTS "name" TEXT,
ADD COLUMN IF NOT EXISTS "kind" TEXT NOT NULL DEFAULT 'rule',
ADD COLUMN IF NOT EXISTS "groupKey" TEXT,
ADD COLUMN IF NOT EXISTS "sortOrder" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS "conditionJson" JSONB,
ADD COLUMN IF NOT EXISTS "runTimingJson" JSONB,
ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX IF NOT EXISTS "AutomationRule_workspaceId_kind_idx"
ON "AutomationRule"("workspaceId", "kind");

CREATE INDEX IF NOT EXISTS "AutomationRule_workspaceId_groupKey_idx"
ON "AutomationRule"("workspaceId", "groupKey");

CREATE TABLE IF NOT EXISTS "AutomationRun" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "ruleId" TEXT,
  "mode" TEXT NOT NULL DEFAULT 'dry_run',
  "status" TEXT NOT NULL DEFAULT 'completed',
  "entityType" TEXT,
  "entityId" TEXT,
  "inputJson" JSONB,
  "resultJson" JSONB,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  "error" TEXT,
  CONSTRAINT "AutomationRun_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "AutomationRunStep" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "runId" TEXT NOT NULL,
  "ruleId" TEXT,
  "actionId" TEXT,
  "actionType" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'completed',
  "order" INTEGER NOT NULL DEFAULT 0,
  "inputJson" JSONB,
  "outputJson" JSONB,
  "error" TEXT,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  CONSTRAINT "AutomationRunStep_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "AutomationRun_workspaceId_startedAt_idx"
ON "AutomationRun"("workspaceId", "startedAt");

CREATE INDEX IF NOT EXISTS "AutomationRun_workspaceId_ruleId_idx"
ON "AutomationRun"("workspaceId", "ruleId");

CREATE INDEX IF NOT EXISTS "AutomationRun_workspaceId_status_idx"
ON "AutomationRun"("workspaceId", "status");

CREATE INDEX IF NOT EXISTS "AutomationRunStep_workspaceId_runId_idx"
ON "AutomationRunStep"("workspaceId", "runId");

CREATE INDEX IF NOT EXISTS "AutomationRunStep_workspaceId_ruleId_idx"
ON "AutomationRunStep"("workspaceId", "ruleId");

CREATE INDEX IF NOT EXISTS "AutomationRunStep_workspaceId_status_idx"
ON "AutomationRunStep"("workspaceId", "status");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AutomationRun_workspaceId_fkey') THEN
    ALTER TABLE "AutomationRun"
    ADD CONSTRAINT "AutomationRun_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AutomationRunStep_workspaceId_fkey') THEN
    ALTER TABLE "AutomationRunStep"
    ADD CONSTRAINT "AutomationRunStep_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AutomationRunStep_runId_fkey') THEN
    ALTER TABLE "AutomationRunStep"
    ADD CONSTRAINT "AutomationRunStep_runId_fkey"
    FOREIGN KEY ("runId") REFERENCES "AutomationRun"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
