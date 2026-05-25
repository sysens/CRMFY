-- UTEL native WebRTC softphone credentials and per-user enablement.

ALTER TABLE "UtelExtensionMapping"
  ADD COLUMN IF NOT EXISTS "sipUsername" TEXT,
  ADD COLUMN IF NOT EXISTS "sipPasswordEncrypted" TEXT,
  ADD COLUMN IF NOT EXISTS "sipState" TEXT,
  ADD COLUMN IF NOT EXISTS "softphoneEnabled" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS "UtelExtensionMapping_workspaceId_softphoneEnabled_idx"
  ON "UtelExtensionMapping"("workspaceId", "softphoneEnabled");
