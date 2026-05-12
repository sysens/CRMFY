-- AlterTable: nothing on Workspace/User (relations are Prisma-only)

-- CreateTable: SalaryConfig
CREATE TABLE "SalaryConfig" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "baseMonthlyCents" BIGINT NOT NULL DEFAULT 0,
  "currency" TEXT NOT NULL DEFAULT 'UZS',
  "workStartTime" TEXT NOT NULL DEFAULT '09:00',
  "workEndTime" TEXT NOT NULL DEFAULT '18:00',
  "workDaysJson" JSONB NOT NULL DEFAULT '[1,2,3,4,5]',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SalaryConfig_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SalaryConfig_workspaceId_userId_key" ON "SalaryConfig"("workspaceId", "userId");
CREATE INDEX "SalaryConfig_workspaceId_idx" ON "SalaryConfig"("workspaceId");

ALTER TABLE "SalaryConfig" ADD CONSTRAINT "SalaryConfig_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SalaryConfig" ADD CONSTRAINT "SalaryConfig_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable: PenaltyRule
CREATE TABLE "PenaltyRule" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "amountCents" BIGINT NOT NULL DEFAULT 0,
  "thresholdMinutes" INTEGER,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PenaltyRule_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PenaltyRule_workspaceId_code_key" ON "PenaltyRule"("workspaceId", "code");
CREATE INDEX "PenaltyRule_workspaceId_idx" ON "PenaltyRule"("workspaceId");

ALTER TABLE "PenaltyRule" ADD CONSTRAINT "PenaltyRule_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable: SalaryAdjustment
CREATE TABLE "SalaryAdjustment" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "date" TIMESTAMP(3) NOT NULL,
  "kind" TEXT NOT NULL,
  "amountCents" BIGINT NOT NULL,
  "description" TEXT NOT NULL,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SalaryAdjustment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SalaryAdjustment_workspaceId_userId_date_idx" ON "SalaryAdjustment"("workspaceId", "userId", "date");
CREATE INDEX "SalaryAdjustment_workspaceId_date_idx" ON "SalaryAdjustment"("workspaceId", "date");

ALTER TABLE "SalaryAdjustment" ADD CONSTRAINT "SalaryAdjustment_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SalaryAdjustment" ADD CONSTRAINT "SalaryAdjustment_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
