ALTER TABLE "Notification"
ADD COLUMN "dedupeKey" TEXT;

CREATE UNIQUE INDEX "Notification_workspaceId_userId_dedupeKey_key"
ON "Notification"("workspaceId", "userId", "dedupeKey");
