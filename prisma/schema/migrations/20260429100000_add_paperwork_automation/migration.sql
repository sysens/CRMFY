-- CRMFY paperwork automation v1
-- Non-destructive migration:
-- - no DROP TABLE
-- - no DROP COLUMN
-- - no TRUNCATE
-- - no DELETE

CREATE TABLE IF NOT EXISTS "CrmDocumentTemplate" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "entityType" TEXT NOT NULL DEFAULT 'deal',
  "contentTemplate" TEXT,
  "defaultFileNameTemplate" TEXT,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CrmDocumentTemplate_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "CrmDocument" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "templateId" TEXT,
  "dealId" TEXT,
  "contactId" TEXT,
  "leadId" TEXT,
  "title" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'created',
  "fileUrl" TEXT,
  "fileName" TEXT,
  "publicUrl" TEXT,
  "publicToken" TEXT,
  "senderName" TEXT,
  "senderSignedAt" TIMESTAMP(3),
  "recipientSignedAt" TIMESTAMP(3),
  "viewedAt" TIMESTAMP(3),
  "valuesJson" JSONB,
  "detailsSnapshotJson" JSONB,
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CrmDocument_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "CrmEntityDetails" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "entityType" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "detailsType" TEXT NOT NULL DEFAULT 'primary',
  "valuesJson" JSONB NOT NULL,
  "updatedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CrmEntityDetails_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "CrmDocumentTemplate_workspaceId_id_key"
ON "CrmDocumentTemplate"("workspaceId", "id");

CREATE INDEX IF NOT EXISTS "CrmDocumentTemplate_workspaceId_active_idx"
ON "CrmDocumentTemplate"("workspaceId", "active");

CREATE INDEX IF NOT EXISTS "CrmDocumentTemplate_workspaceId_entityType_idx"
ON "CrmDocumentTemplate"("workspaceId", "entityType");

CREATE UNIQUE INDEX IF NOT EXISTS "CrmDocument_workspaceId_id_key"
ON "CrmDocument"("workspaceId", "id");

CREATE UNIQUE INDEX IF NOT EXISTS "CrmDocument_workspaceId_publicToken_key"
ON "CrmDocument"("workspaceId", "publicToken");

CREATE INDEX IF NOT EXISTS "CrmDocument_workspaceId_dealId_idx"
ON "CrmDocument"("workspaceId", "dealId");

CREATE INDEX IF NOT EXISTS "CrmDocument_workspaceId_contactId_idx"
ON "CrmDocument"("workspaceId", "contactId");

CREATE INDEX IF NOT EXISTS "CrmDocument_workspaceId_leadId_idx"
ON "CrmDocument"("workspaceId", "leadId");

CREATE INDEX IF NOT EXISTS "CrmDocument_workspaceId_templateId_idx"
ON "CrmDocument"("workspaceId", "templateId");

CREATE INDEX IF NOT EXISTS "CrmDocument_workspaceId_status_idx"
ON "CrmDocument"("workspaceId", "status");

CREATE INDEX IF NOT EXISTS "CrmDocument_createdByUserId_idx"
ON "CrmDocument"("createdByUserId");

CREATE UNIQUE INDEX IF NOT EXISTS "CrmEntityDetails_workspaceId_entityType_entityId_detailsType_key"
ON "CrmEntityDetails"("workspaceId", "entityType", "entityId", "detailsType");

CREATE INDEX IF NOT EXISTS "CrmEntityDetails_workspaceId_entityType_entityId_idx"
ON "CrmEntityDetails"("workspaceId", "entityType", "entityId");

CREATE INDEX IF NOT EXISTS "CrmEntityDetails_updatedByUserId_idx"
ON "CrmEntityDetails"("updatedByUserId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CrmDocumentTemplate_workspaceId_fkey') THEN
    ALTER TABLE "CrmDocumentTemplate"
    ADD CONSTRAINT "CrmDocumentTemplate_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CrmDocument_workspaceId_fkey') THEN
    ALTER TABLE "CrmDocument"
    ADD CONSTRAINT "CrmDocument_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CrmDocument_templateId_fkey') THEN
    ALTER TABLE "CrmDocument"
    ADD CONSTRAINT "CrmDocument_templateId_fkey"
    FOREIGN KEY ("workspaceId", "templateId") REFERENCES "CrmDocumentTemplate"("workspaceId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CrmDocument_dealId_fkey') THEN
    ALTER TABLE "CrmDocument"
    ADD CONSTRAINT "CrmDocument_dealId_fkey"
    FOREIGN KEY ("workspaceId", "dealId") REFERENCES "Deal"("workspaceId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CrmDocument_contactId_fkey') THEN
    ALTER TABLE "CrmDocument"
    ADD CONSTRAINT "CrmDocument_contactId_fkey"
    FOREIGN KEY ("workspaceId", "contactId") REFERENCES "Contact"("workspaceId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CrmDocument_leadId_fkey') THEN
    ALTER TABLE "CrmDocument"
    ADD CONSTRAINT "CrmDocument_leadId_fkey"
    FOREIGN KEY ("workspaceId", "leadId") REFERENCES "Lead"("workspaceId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CrmDocument_createdByUserId_fkey') THEN
    ALTER TABLE "CrmDocument"
    ADD CONSTRAINT "CrmDocument_createdByUserId_fkey"
    FOREIGN KEY ("createdByUserId") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CrmEntityDetails_workspaceId_fkey') THEN
    ALTER TABLE "CrmEntityDetails"
    ADD CONSTRAINT "CrmEntityDetails_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CrmEntityDetails_updatedByUserId_fkey') THEN
    ALTER TABLE "CrmEntityDetails"
    ADD CONSTRAINT "CrmEntityDetails_updatedByUserId_fkey"
    FOREIGN KEY ("updatedByUserId") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
