-- UTEL projection sync and extension mapping.

ALTER TABLE "UtelAccount"
  ADD COLUMN IF NOT EXISTS "callHistorySyncedAt" TIMESTAMP(3);

ALTER TABLE "Call"
  ADD COLUMN IF NOT EXISTS "recordingRetryCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "recordingLastError" TEXT,
  ADD COLUMN IF NOT EXISTS "recordingNextRetryAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "UtelExtensionMapping" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "utelAccountId" TEXT NOT NULL,
  "extension" TEXT NOT NULL,
  "title" TEXT,
  "reachable" BOOLEAN,
  "userId" TEXT,
  "syncedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "UtelExtensionMapping_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "UtelExtensionMapping_workspaceId_utelAccountId_extension_key"
  ON "UtelExtensionMapping"("workspaceId", "utelAccountId", "extension");

CREATE INDEX IF NOT EXISTS "UtelExtensionMapping_workspaceId_userId_idx"
  ON "UtelExtensionMapping"("workspaceId", "userId");

DO $$ BEGIN
  ALTER TABLE "UtelExtensionMapping"
    ADD CONSTRAINT "UtelExtensionMapping_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "UtelExtensionMapping"
    ADD CONSTRAINT "UtelExtensionMapping_utelAccountId_fkey"
    FOREIGN KEY ("utelAccountId") REFERENCES "UtelAccount"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TABLE "UtelExtensionMapping"
    ADD CONSTRAINT "UtelExtensionMapping_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;
