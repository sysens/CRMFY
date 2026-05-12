-- Workspace.inboxRoutingMode: per_user (default) | centralized
ALTER TABLE "Workspace" ADD COLUMN IF NOT EXISTS "inboxRoutingMode" TEXT NOT NULL DEFAULT 'per_user';

-- Lead distribution (round-robin) config — centralized rejimda ishlatiladi
ALTER TABLE "Workspace" ADD COLUMN IF NOT EXISTS "leadDistributionRoleName" TEXT NOT NULL DEFAULT 'Operator';
ALTER TABLE "Workspace" ADD COLUMN IF NOT EXISTS "leadDistributionRequireOnline" BOOLEAN NOT NULL DEFAULT true;
