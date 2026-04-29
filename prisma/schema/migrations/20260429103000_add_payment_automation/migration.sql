-- CRMFY payment automation v1
-- Non-destructive migration:
-- - no DROP TABLE
-- - no DROP COLUMN
-- - no TRUNCATE
-- - no DELETE

CREATE TABLE IF NOT EXISTS "CrmPaymentLink" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "dealId" TEXT,
  "contactId" TEXT,
  "leadId" TEXT,
  "title" TEXT NOT NULL,
  "description" TEXT,
  "amountCents" INTEGER NOT NULL DEFAULT 0,
  "currency" TEXT NOT NULL DEFAULT 'USD',
  "sourceType" TEXT NOT NULL DEFAULT 'order',
  "sourceId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'created',
  "publicToken" TEXT,
  "publicUrl" TEXT,
  "productsJson" JSONB,
  "metadataJson" JSONB,
  "openedAt" TIMESTAMP(3),
  "paidAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3),
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CrmPaymentLink_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "CrmPaymentResource" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "dealId" TEXT,
  "contactId" TEXT,
  "leadId" TEXT,
  "resourceType" TEXT NOT NULL DEFAULT 'invoice',
  "title" TEXT NOT NULL,
  "amountCents" INTEGER NOT NULL DEFAULT 0,
  "currency" TEXT NOT NULL DEFAULT 'USD',
  "status" TEXT NOT NULL DEFAULT 'created',
  "sourceJson" JSONB,
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CrmPaymentResource_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "CrmPayment" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "dealId" TEXT,
  "contactId" TEXT,
  "leadId" TEXT,
  "paymentLinkId" TEXT,
  "resourceId" TEXT,
  "sourceType" TEXT NOT NULL DEFAULT 'payment_link',
  "sourceId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "amountCents" INTEGER NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'USD',
  "provider" TEXT,
  "externalPaymentId" TEXT,
  "failureReason" TEXT,
  "metadataJson" JSONB,
  "createdByUserId" TEXT,
  "paidAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CrmPayment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "CrmPaymentLink_workspaceId_id_key"
ON "CrmPaymentLink"("workspaceId", "id");

CREATE UNIQUE INDEX IF NOT EXISTS "CrmPaymentLink_workspaceId_publicToken_key"
ON "CrmPaymentLink"("workspaceId", "publicToken");

CREATE INDEX IF NOT EXISTS "CrmPaymentLink_workspaceId_dealId_idx"
ON "CrmPaymentLink"("workspaceId", "dealId");

CREATE INDEX IF NOT EXISTS "CrmPaymentLink_workspaceId_contactId_idx"
ON "CrmPaymentLink"("workspaceId", "contactId");

CREATE INDEX IF NOT EXISTS "CrmPaymentLink_workspaceId_leadId_idx"
ON "CrmPaymentLink"("workspaceId", "leadId");

CREATE INDEX IF NOT EXISTS "CrmPaymentLink_workspaceId_sourceType_sourceId_idx"
ON "CrmPaymentLink"("workspaceId", "sourceType", "sourceId");

CREATE INDEX IF NOT EXISTS "CrmPaymentLink_workspaceId_status_idx"
ON "CrmPaymentLink"("workspaceId", "status");

CREATE INDEX IF NOT EXISTS "CrmPaymentLink_createdByUserId_idx"
ON "CrmPaymentLink"("createdByUserId");

CREATE UNIQUE INDEX IF NOT EXISTS "CrmPayment_workspaceId_id_key"
ON "CrmPayment"("workspaceId", "id");

CREATE INDEX IF NOT EXISTS "CrmPayment_workspaceId_dealId_idx"
ON "CrmPayment"("workspaceId", "dealId");

CREATE INDEX IF NOT EXISTS "CrmPayment_workspaceId_contactId_idx"
ON "CrmPayment"("workspaceId", "contactId");

CREATE INDEX IF NOT EXISTS "CrmPayment_workspaceId_leadId_idx"
ON "CrmPayment"("workspaceId", "leadId");

CREATE INDEX IF NOT EXISTS "CrmPayment_workspaceId_paymentLinkId_idx"
ON "CrmPayment"("workspaceId", "paymentLinkId");

CREATE INDEX IF NOT EXISTS "CrmPayment_workspaceId_resourceId_idx"
ON "CrmPayment"("workspaceId", "resourceId");

CREATE INDEX IF NOT EXISTS "CrmPayment_workspaceId_sourceType_sourceId_idx"
ON "CrmPayment"("workspaceId", "sourceType", "sourceId");

CREATE INDEX IF NOT EXISTS "CrmPayment_workspaceId_status_idx"
ON "CrmPayment"("workspaceId", "status");

CREATE INDEX IF NOT EXISTS "CrmPayment_createdByUserId_idx"
ON "CrmPayment"("createdByUserId");

CREATE UNIQUE INDEX IF NOT EXISTS "CrmPaymentResource_workspaceId_id_key"
ON "CrmPaymentResource"("workspaceId", "id");

CREATE INDEX IF NOT EXISTS "CrmPaymentResource_workspaceId_dealId_idx"
ON "CrmPaymentResource"("workspaceId", "dealId");

CREATE INDEX IF NOT EXISTS "CrmPaymentResource_workspaceId_contactId_idx"
ON "CrmPaymentResource"("workspaceId", "contactId");

CREATE INDEX IF NOT EXISTS "CrmPaymentResource_workspaceId_leadId_idx"
ON "CrmPaymentResource"("workspaceId", "leadId");

CREATE INDEX IF NOT EXISTS "CrmPaymentResource_workspaceId_resourceType_idx"
ON "CrmPaymentResource"("workspaceId", "resourceType");

CREATE INDEX IF NOT EXISTS "CrmPaymentResource_workspaceId_status_idx"
ON "CrmPaymentResource"("workspaceId", "status");

CREATE INDEX IF NOT EXISTS "CrmPaymentResource_createdByUserId_idx"
ON "CrmPaymentResource"("createdByUserId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CrmPaymentLink_workspaceId_fkey') THEN
    ALTER TABLE "CrmPaymentLink"
    ADD CONSTRAINT "CrmPaymentLink_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CrmPaymentLink_dealId_fkey') THEN
    ALTER TABLE "CrmPaymentLink"
    ADD CONSTRAINT "CrmPaymentLink_dealId_fkey"
    FOREIGN KEY ("workspaceId", "dealId") REFERENCES "Deal"("workspaceId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CrmPaymentLink_contactId_fkey') THEN
    ALTER TABLE "CrmPaymentLink"
    ADD CONSTRAINT "CrmPaymentLink_contactId_fkey"
    FOREIGN KEY ("workspaceId", "contactId") REFERENCES "Contact"("workspaceId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CrmPaymentLink_leadId_fkey') THEN
    ALTER TABLE "CrmPaymentLink"
    ADD CONSTRAINT "CrmPaymentLink_leadId_fkey"
    FOREIGN KEY ("workspaceId", "leadId") REFERENCES "Lead"("workspaceId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CrmPaymentLink_createdByUserId_fkey') THEN
    ALTER TABLE "CrmPaymentLink"
    ADD CONSTRAINT "CrmPaymentLink_createdByUserId_fkey"
    FOREIGN KEY ("createdByUserId") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CrmPaymentResource_workspaceId_fkey') THEN
    ALTER TABLE "CrmPaymentResource"
    ADD CONSTRAINT "CrmPaymentResource_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CrmPaymentResource_dealId_fkey') THEN
    ALTER TABLE "CrmPaymentResource"
    ADD CONSTRAINT "CrmPaymentResource_dealId_fkey"
    FOREIGN KEY ("workspaceId", "dealId") REFERENCES "Deal"("workspaceId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CrmPaymentResource_contactId_fkey') THEN
    ALTER TABLE "CrmPaymentResource"
    ADD CONSTRAINT "CrmPaymentResource_contactId_fkey"
    FOREIGN KEY ("workspaceId", "contactId") REFERENCES "Contact"("workspaceId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CrmPaymentResource_leadId_fkey') THEN
    ALTER TABLE "CrmPaymentResource"
    ADD CONSTRAINT "CrmPaymentResource_leadId_fkey"
    FOREIGN KEY ("workspaceId", "leadId") REFERENCES "Lead"("workspaceId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CrmPaymentResource_createdByUserId_fkey') THEN
    ALTER TABLE "CrmPaymentResource"
    ADD CONSTRAINT "CrmPaymentResource_createdByUserId_fkey"
    FOREIGN KEY ("createdByUserId") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CrmPayment_workspaceId_fkey') THEN
    ALTER TABLE "CrmPayment"
    ADD CONSTRAINT "CrmPayment_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CrmPayment_dealId_fkey') THEN
    ALTER TABLE "CrmPayment"
    ADD CONSTRAINT "CrmPayment_dealId_fkey"
    FOREIGN KEY ("workspaceId", "dealId") REFERENCES "Deal"("workspaceId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CrmPayment_contactId_fkey') THEN
    ALTER TABLE "CrmPayment"
    ADD CONSTRAINT "CrmPayment_contactId_fkey"
    FOREIGN KEY ("workspaceId", "contactId") REFERENCES "Contact"("workspaceId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CrmPayment_leadId_fkey') THEN
    ALTER TABLE "CrmPayment"
    ADD CONSTRAINT "CrmPayment_leadId_fkey"
    FOREIGN KEY ("workspaceId", "leadId") REFERENCES "Lead"("workspaceId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CrmPayment_paymentLinkId_fkey') THEN
    ALTER TABLE "CrmPayment"
    ADD CONSTRAINT "CrmPayment_paymentLinkId_fkey"
    FOREIGN KEY ("workspaceId", "paymentLinkId") REFERENCES "CrmPaymentLink"("workspaceId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CrmPayment_resourceId_fkey') THEN
    ALTER TABLE "CrmPayment"
    ADD CONSTRAINT "CrmPayment_resourceId_fkey"
    FOREIGN KEY ("workspaceId", "resourceId") REFERENCES "CrmPaymentResource"("workspaceId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CrmPayment_createdByUserId_fkey') THEN
    ALTER TABLE "CrmPayment"
    ADD CONSTRAINT "CrmPayment_createdByUserId_fkey"
    FOREIGN KEY ("createdByUserId") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
