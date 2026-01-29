-- create-admin skripti qo'shgan ustunlar / create-admin drift qismi
-- Bu migration "applied" deb belgilansa, migrate dev drift ko'rsatmaydi.

DO $$ BEGIN
  CREATE TYPE "StageType" AS ENUM ('normal', 'won', 'lost');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "isAdmin" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "avatarUrl" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "pendingEmail" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "dashboardConfig" JSONB;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "kanbanSettings" JSONB;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "emailVerificationToken" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "emailVerificationExpires" TIMESTAMP(3);

ALTER TABLE "Workspace" ADD COLUMN IF NOT EXISTS "expiresAt" TIMESTAMP(3);
ALTER TABLE "Workspace" ADD COLUMN IF NOT EXISTS "isPaid" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Workspace" ADD COLUMN IF NOT EXISTS "hasBranches" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Workspace" ADD COLUMN IF NOT EXISTS "trialEndsAt" TIMESTAMP(3);
ALTER TABLE "Workspace" ADD COLUMN IF NOT EXISTS "autoAssignLeads" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "WorkspaceMember" ADD COLUMN IF NOT EXISTS "branchId" TEXT;
ALTER TABLE "WorkspaceMember" ADD COLUMN IF NOT EXISTS "departmentId" TEXT;
ALTER TABLE "WorkspaceMember" ADD COLUMN IF NOT EXISTS "customRoleId" TEXT;
ALTER TABLE "WorkspaceMember" ADD COLUMN IF NOT EXISTS "lastAssignedAt" TIMESTAMP(3);

ALTER TABLE "Pipeline" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);

ALTER TABLE "Stage" ADD COLUMN IF NOT EXISTS "creatorId" TEXT;
ALTER TABLE "Stage" ADD COLUMN IF NOT EXISTS "workspaceName" TEXT;
ALTER TABLE "Stage" ADD COLUMN IF NOT EXISTS "pipelineName" TEXT;
ALTER TABLE "Stage" ADD COLUMN IF NOT EXISTS "creatorName" TEXT;
ALTER TABLE "Stage" ADD COLUMN IF NOT EXISTS "stageType" "StageType" DEFAULT 'normal'::"StageType";
ALTER TABLE "Stage" ADD COLUMN IF NOT EXISTS "maxInactiveDays" INTEGER NOT NULL DEFAULT 3;
ALTER TABLE "Stage" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);
