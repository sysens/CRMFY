CREATE TYPE "CustomerPortalAccessStatus" AS ENUM ('pending', 'approved', 'rejected', 'revoked');

CREATE TABLE "CustomerPortalAccessGrant" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "externalApp" TEXT NOT NULL DEFAULT 'bitrx',
    "externalUserId" TEXT NOT NULL,
    "externalUserEmail" TEXT,
    "status" "CustomerPortalAccessStatus" NOT NULL DEFAULT 'pending',
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),
    "decidedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomerPortalAccessGrant_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CustomerPortalAccessGrant_workspaceId_externalApp_externalUserId_contactId_key"
    ON "CustomerPortalAccessGrant"("workspaceId", "externalApp", "externalUserId", "contactId");
CREATE INDEX "CustomerPortalAccessGrant_workspaceId_status_requestedAt_idx"
    ON "CustomerPortalAccessGrant"("workspaceId", "status", "requestedAt");
CREATE INDEX "CustomerPortalAccessGrant_workspaceId_contactId_idx"
    ON "CustomerPortalAccessGrant"("workspaceId", "contactId");
CREATE INDEX "CustomerPortalAccessGrant_externalApp_externalUserId_idx"
    ON "CustomerPortalAccessGrant"("externalApp", "externalUserId");
CREATE INDEX "CustomerPortalAccessGrant_decidedByUserId_idx"
    ON "CustomerPortalAccessGrant"("decidedByUserId");

ALTER TABLE "CustomerPortalAccessGrant"
    ADD CONSTRAINT "CustomerPortalAccessGrant_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CustomerPortalAccessGrant"
    ADD CONSTRAINT "CustomerPortalAccessGrant_workspaceId_contactId_fkey"
    FOREIGN KEY ("workspaceId", "contactId") REFERENCES "Contact"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
