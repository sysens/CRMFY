-- Track when a lead/application entered its current kanban stage.
ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "statusChangedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE "Lead" SET "statusChangedAt" = COALESCE("updatedAt", "createdAt", CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS "Lead_workspaceId_status_statusChangedAt_idx" ON "Lead"("workspaceId", "status", "statusChangedAt" DESC);

ALTER TABLE "Application" ADD COLUMN IF NOT EXISTS "statusChangedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE "Application" SET "statusChangedAt" = COALESCE("updatedAt", "createdAt", CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS "Application_workspaceId_status_statusChangedAt_idx" ON "Application"("workspaceId", "status", "statusChangedAt" DESC);
