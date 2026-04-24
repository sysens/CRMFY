-- Safe additive migration for:
-- - Org structure (`OrgUnit` + compat columns/backfill)
-- - Presence tracking
-- - Sales scripts
-- - Workflow runtime extensions
--
-- This migration is intentionally non-destructive:
-- - no DROP TABLE
-- - no TRUNCATE
-- - no data wipe

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'OrgUnitType') THEN
    CREATE TYPE "OrgUnitType" AS ENUM ('BRANCH', 'DEPARTMENT', 'TEAM', 'POSITION', 'CUSTOM');
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'EmployeeStatus') THEN
    CREATE TYPE "EmployeeStatus" AS ENUM ('ONLINE', 'AWAY', 'OFFLINE');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "OrgUnit" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "parentId" TEXT,
  "type" "OrgUnitType" NOT NULL,
  "name" TEXT NOT NULL,
  "managerUserId" TEXT,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "OrgUnit_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "WorkspaceMember"
ADD COLUMN IF NOT EXISTS "orgUnitId" TEXT;

ALTER TABLE "Branch"
ADD COLUMN IF NOT EXISTS "orgUnitId" TEXT;

ALTER TABLE "Department"
ADD COLUMN IF NOT EXISTS "orgUnitId" TEXT;

CREATE INDEX IF NOT EXISTS "WorkspaceMember_workspaceId_orgUnitId_idx"
ON "WorkspaceMember"("workspaceId", "orgUnitId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_indexes
    WHERE schemaname = 'public'
      AND indexname = 'Branch_orgUnitId_key'
  ) THEN
    IF EXISTS (
      SELECT 1
      FROM "Branch"
      WHERE "orgUnitId" IS NOT NULL
      GROUP BY "orgUnitId"
      HAVING COUNT(*) > 1
    ) THEN
      RAISE NOTICE 'Skipping Branch_orgUnitId_key because duplicate orgUnitId values exist.';
    ELSE
      CREATE UNIQUE INDEX "Branch_orgUnitId_key" ON "Branch"("orgUnitId");
    END IF;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_indexes
    WHERE schemaname = 'public'
      AND indexname = 'Department_orgUnitId_key'
  ) THEN
    IF EXISTS (
      SELECT 1
      FROM "Department"
      WHERE "orgUnitId" IS NOT NULL
      GROUP BY "orgUnitId"
      HAVING COUNT(*) > 1
    ) THEN
      RAISE NOTICE 'Skipping Department_orgUnitId_key because duplicate orgUnitId values exist.';
    ELSE
      CREATE UNIQUE INDEX "Department_orgUnitId_key" ON "Department"("orgUnitId");
    END IF;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "OrgUnit_workspaceId_parentId_idx"
ON "OrgUnit"("workspaceId", "parentId");

CREATE INDEX IF NOT EXISTS "OrgUnit_workspaceId_type_isActive_idx"
ON "OrgUnit"("workspaceId", "type", "isActive");

CREATE INDEX IF NOT EXISTS "OrgUnit_managerUserId_idx"
ON "OrgUnit"("managerUserId");

CREATE UNIQUE INDEX IF NOT EXISTS "OrgUnit_workspaceId_id_key"
ON "OrgUnit"("workspaceId", "id");

INSERT INTO "OrgUnit" (
  "id",
  "workspaceId",
  "parentId",
  "type",
  "name",
  "managerUserId",
  "sortOrder",
  "isActive",
  "createdAt",
  "updatedAt"
)
SELECT
  md5('branch:' || b."id"),
  b."workspaceId",
  NULL,
  'BRANCH'::"OrgUnitType",
  b."name",
  NULL,
  0,
  true,
  COALESCE(b."createdAt", CURRENT_TIMESTAMP),
  COALESCE(b."updatedAt", CURRENT_TIMESTAMP)
FROM "Branch" AS b
LEFT JOIN "OrgUnit" AS ou
  ON ou."workspaceId" = b."workspaceId"
 AND ou."id" = md5('branch:' || b."id")
WHERE b."orgUnitId" IS NULL
  AND ou."id" IS NULL;

UPDATE "Branch" AS b
SET "orgUnitId" = md5('branch:' || b."id")
WHERE b."orgUnitId" IS NULL;

INSERT INTO "OrgUnit" (
  "id",
  "workspaceId",
  "parentId",
  "type",
  "name",
  "managerUserId",
  "sortOrder",
  "isActive",
  "createdAt",
  "updatedAt"
)
SELECT
  md5('department:' || d."id"),
  d."workspaceId",
  b."orgUnitId",
  'DEPARTMENT'::"OrgUnitType",
  d."name",
  NULL,
  0,
  true,
  COALESCE(d."createdAt", CURRENT_TIMESTAMP),
  COALESCE(d."updatedAt", CURRENT_TIMESTAMP)
FROM "Department" AS d
JOIN "Branch" AS b
  ON b."workspaceId" = d."workspaceId"
 AND b."id" = d."branchId"
LEFT JOIN "OrgUnit" AS ou
  ON ou."workspaceId" = d."workspaceId"
 AND ou."id" = md5('department:' || d."id")
WHERE d."orgUnitId" IS NULL
  AND ou."id" IS NULL;

UPDATE "Department" AS d
SET "orgUnitId" = md5('department:' || d."id")
WHERE d."orgUnitId" IS NULL;

UPDATE "WorkspaceMember" AS wm
SET "orgUnitId" = d."orgUnitId"
FROM "Department" AS d
WHERE wm."workspaceId" = d."workspaceId"
  AND wm."departmentId" = d."id"
  AND wm."orgUnitId" IS NULL
  AND d."orgUnitId" IS NOT NULL;

UPDATE "WorkspaceMember" AS wm
SET "orgUnitId" = b."orgUnitId"
FROM "Branch" AS b
WHERE wm."workspaceId" = b."workspaceId"
  AND wm."branchId" = b."id"
  AND wm."orgUnitId" IS NULL
  AND b."orgUnitId" IS NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'OrgUnit_workspaceId_fkey') THEN
    ALTER TABLE "OrgUnit"
    ADD CONSTRAINT "OrgUnit_workspaceId_fkey"
    FOREIGN KEY ("workspaceId")
    REFERENCES "Workspace"("id")
    ON DELETE CASCADE
    ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'OrgUnit_managerUserId_fkey') THEN
    ALTER TABLE "OrgUnit"
    ADD CONSTRAINT "OrgUnit_managerUserId_fkey"
    FOREIGN KEY ("managerUserId")
    REFERENCES "User"("id")
    ON DELETE SET NULL
    ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'OrgUnit_workspaceId_parentId_fkey') THEN
    ALTER TABLE "OrgUnit"
    ADD CONSTRAINT "OrgUnit_workspaceId_parentId_fkey"
    FOREIGN KEY ("workspaceId", "parentId")
    REFERENCES "OrgUnit"("workspaceId", "id")
    ON DELETE SET NULL
    ON UPDATE CASCADE
    NOT VALID;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WorkspaceMember_workspaceId_orgUnitId_fkey') THEN
    ALTER TABLE "WorkspaceMember"
    ADD CONSTRAINT "WorkspaceMember_workspaceId_orgUnitId_fkey"
    FOREIGN KEY ("workspaceId", "orgUnitId")
    REFERENCES "OrgUnit"("workspaceId", "id")
    ON DELETE SET NULL
    ON UPDATE CASCADE
    NOT VALID;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Branch_workspaceId_orgUnitId_fkey') THEN
    ALTER TABLE "Branch"
    ADD CONSTRAINT "Branch_workspaceId_orgUnitId_fkey"
    FOREIGN KEY ("workspaceId", "orgUnitId")
    REFERENCES "OrgUnit"("workspaceId", "id")
    ON DELETE SET NULL
    ON UPDATE CASCADE
    NOT VALID;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Department_workspaceId_orgUnitId_fkey') THEN
    ALTER TABLE "Department"
    ADD CONSTRAINT "Department_workspaceId_orgUnitId_fkey"
    FOREIGN KEY ("workspaceId", "orgUnitId")
    REFERENCES "OrgUnit"("workspaceId", "id")
    ON DELETE SET NULL
    ON UPDATE CASCADE
    NOT VALID;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "EmployeePresence" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "status" "EmployeeStatus" NOT NULL DEFAULT 'OFFLINE',
  "clockedInAt" TIMESTAMP(3),
  "clockedOutAt" TIMESTAMP(3),
  "totalMinutesToday" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "EmployeePresence_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "EmployeePresence_workspaceId_userId_key"
ON "EmployeePresence"("workspaceId", "userId");

CREATE INDEX IF NOT EXISTS "EmployeePresence_workspaceId_idx"
ON "EmployeePresence"("workspaceId");

CREATE INDEX IF NOT EXISTS "EmployeePresence_workspaceId_status_idx"
ON "EmployeePresence"("workspaceId", "status");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'EmployeePresence_workspaceId_fkey') THEN
    ALTER TABLE "EmployeePresence"
    ADD CONSTRAINT "EmployeePresence_workspaceId_fkey"
    FOREIGN KEY ("workspaceId")
    REFERENCES "Workspace"("id")
    ON DELETE CASCADE
    ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'EmployeePresence_userId_fkey') THEN
    ALTER TABLE "EmployeePresence"
    ADD CONSTRAINT "EmployeePresence_userId_fkey"
    FOREIGN KEY ("userId")
    REFERENCES "User"("id")
    ON DELETE CASCADE
    ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "PresenceLog" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "ipAddress" TEXT,
  "userAgent" TEXT,
  "metadata" JSONB,

  CONSTRAINT "PresenceLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "PresenceLog_workspaceId_userId_idx"
ON "PresenceLog"("workspaceId", "userId");

CREATE INDEX IF NOT EXISTS "PresenceLog_workspaceId_timestamp_idx"
ON "PresenceLog"("workspaceId", "timestamp");

CREATE INDEX IF NOT EXISTS "PresenceLog_userId_timestamp_idx"
ON "PresenceLog"("userId", "timestamp");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PresenceLog_workspaceId_fkey') THEN
    ALTER TABLE "PresenceLog"
    ADD CONSTRAINT "PresenceLog_workspaceId_fkey"
    FOREIGN KEY ("workspaceId")
    REFERENCES "Workspace"("id")
    ON DELETE CASCADE
    ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PresenceLog_userId_fkey') THEN
    ALTER TABLE "PresenceLog"
    ADD CONSTRAINT "PresenceLog_userId_fkey"
    FOREIGN KEY ("userId")
    REFERENCES "User"("id")
    ON DELETE CASCADE
    ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "SalesScript" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "SalesScript_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "SalesScript_workspaceId_idx"
ON "SalesScript"("workspaceId");

CREATE INDEX IF NOT EXISTS "SalesScript_workspaceId_isActive_idx"
ON "SalesScript"("workspaceId", "isActive");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SalesScript_workspaceId_fkey') THEN
    ALTER TABLE "SalesScript"
    ADD CONSTRAINT "SalesScript_workspaceId_fkey"
    FOREIGN KEY ("workspaceId")
    REFERENCES "Workspace"("id")
    ON DELETE CASCADE
    ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "ScriptNode" (
  "id" TEXT NOT NULL,
  "scriptId" TEXT NOT NULL,
  "parentId" TEXT,
  "type" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "order" INTEGER NOT NULL DEFAULT 0,
  "options" JSONB,
  "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "ScriptNode_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ScriptNode_scriptId_idx"
ON "ScriptNode"("scriptId");

CREATE INDEX IF NOT EXISTS "ScriptNode_scriptId_parentId_idx"
ON "ScriptNode"("scriptId", "parentId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ScriptNode_scriptId_fkey') THEN
    ALTER TABLE "ScriptNode"
    ADD CONSTRAINT "ScriptNode_scriptId_fkey"
    FOREIGN KEY ("scriptId")
    REFERENCES "SalesScript"("id")
    ON DELETE CASCADE
    ON UPDATE CASCADE;
  END IF;
END $$;

ALTER TABLE "WorkflowExecution"
ADD COLUMN IF NOT EXISTS "workspaceId" TEXT;

ALTER TABLE "WorkflowExecution"
ADD COLUMN IF NOT EXISTS "entityType" TEXT;

ALTER TABLE "WorkflowExecution"
ADD COLUMN IF NOT EXISTS "entityId" TEXT;

ALTER TABLE "WorkflowExecution"
ADD COLUMN IF NOT EXISTS "currentNodeId" TEXT;

ALTER TABLE "WorkflowExecution"
ADD COLUMN IF NOT EXISTS "waitingFor" TEXT;

ALTER TABLE "WorkflowExecution"
ADD COLUMN IF NOT EXISTS "waitUntil" TIMESTAMP(3);

UPDATE "WorkflowExecution" AS we
SET "workspaceId" = w."workspaceId"
FROM "Workflow" AS w
WHERE we."workflowId" = w."id"
  AND we."workspaceId" IS NULL;

ALTER TABLE "WorkflowExecution"
ALTER COLUMN "workspaceId" SET NOT NULL;

CREATE INDEX IF NOT EXISTS "WorkflowExecution_workspaceId_workflowId_idx"
ON "WorkflowExecution"("workspaceId", "workflowId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WorkflowExecution_workspaceId_fkey') THEN
    ALTER TABLE "WorkflowExecution"
    ADD CONSTRAINT "WorkflowExecution_workspaceId_fkey"
    FOREIGN KEY ("workspaceId")
    REFERENCES "Workspace"("id")
    ON DELETE CASCADE
    ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "WorkflowExecutionStep" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "workflowId" TEXT NOT NULL,
  "executionId" TEXT NOT NULL,
  "nodeId" TEXT,
  "nodeType" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'completed',
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  "input" JSONB,
  "output" JSONB,
  "error" TEXT,

  CONSTRAINT "WorkflowExecutionStep_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "WorkflowExecutionStep_workspaceId_executionId_idx"
ON "WorkflowExecutionStep"("workspaceId", "executionId");

CREATE INDEX IF NOT EXISTS "WorkflowExecutionStep_workspaceId_workflowId_idx"
ON "WorkflowExecutionStep"("workspaceId", "workflowId");

CREATE INDEX IF NOT EXISTS "WorkflowExecutionStep_status_idx"
ON "WorkflowExecutionStep"("status");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WorkflowExecutionStep_workspaceId_fkey') THEN
    ALTER TABLE "WorkflowExecutionStep"
    ADD CONSTRAINT "WorkflowExecutionStep_workspaceId_fkey"
    FOREIGN KEY ("workspaceId")
    REFERENCES "Workspace"("id")
    ON DELETE CASCADE
    ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WorkflowExecutionStep_workflowId_fkey') THEN
    ALTER TABLE "WorkflowExecutionStep"
    ADD CONSTRAINT "WorkflowExecutionStep_workflowId_fkey"
    FOREIGN KEY ("workflowId")
    REFERENCES "Workflow"("id")
    ON DELETE CASCADE
    ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WorkflowExecutionStep_executionId_fkey') THEN
    ALTER TABLE "WorkflowExecutionStep"
    ADD CONSTRAINT "WorkflowExecutionStep_executionId_fkey"
    FOREIGN KEY ("executionId")
    REFERENCES "WorkflowExecution"("id")
    ON DELETE CASCADE
    ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "WorkflowApproval" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "executionId" TEXT NOT NULL,
  "stepId" TEXT NOT NULL,
  "targetType" TEXT NOT NULL,
  "targetUserId" TEXT,
  "targetOrgUnitId" TEXT,
  "title" TEXT,
  "description" TEXT,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decidedAt" TIMESTAMP(3),
  "decisionNote" TEXT,
  "decisionPayload" JSONB,

  CONSTRAINT "WorkflowApproval_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "WorkflowApproval_workspaceId_status_idx"
ON "WorkflowApproval"("workspaceId", "status");

CREATE INDEX IF NOT EXISTS "WorkflowApproval_executionId_idx"
ON "WorkflowApproval"("executionId");

CREATE INDEX IF NOT EXISTS "WorkflowApproval_stepId_idx"
ON "WorkflowApproval"("stepId");

CREATE INDEX IF NOT EXISTS "WorkflowApproval_targetUserId_idx"
ON "WorkflowApproval"("targetUserId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WorkflowApproval_workspaceId_fkey') THEN
    ALTER TABLE "WorkflowApproval"
    ADD CONSTRAINT "WorkflowApproval_workspaceId_fkey"
    FOREIGN KEY ("workspaceId")
    REFERENCES "Workspace"("id")
    ON DELETE CASCADE
    ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WorkflowApproval_executionId_fkey') THEN
    ALTER TABLE "WorkflowApproval"
    ADD CONSTRAINT "WorkflowApproval_executionId_fkey"
    FOREIGN KEY ("executionId")
    REFERENCES "WorkflowExecution"("id")
    ON DELETE CASCADE
    ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WorkflowApproval_stepId_fkey') THEN
    ALTER TABLE "WorkflowApproval"
    ADD CONSTRAINT "WorkflowApproval_stepId_fkey"
    FOREIGN KEY ("stepId")
    REFERENCES "WorkflowExecutionStep"("id")
    ON DELETE CASCADE
    ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WorkflowApproval_targetUserId_fkey') THEN
    ALTER TABLE "WorkflowApproval"
    ADD CONSTRAINT "WorkflowApproval_targetUserId_fkey"
    FOREIGN KEY ("targetUserId")
    REFERENCES "User"("id")
    ON DELETE SET NULL
    ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WorkflowApproval_workspaceId_targetOrgUnitId_fkey') THEN
    ALTER TABLE "WorkflowApproval"
    ADD CONSTRAINT "WorkflowApproval_workspaceId_targetOrgUnitId_fkey"
    FOREIGN KEY ("workspaceId", "targetOrgUnitId")
    REFERENCES "OrgUnit"("workspaceId", "id")
    ON DELETE SET NULL
    ON UPDATE CASCADE
    NOT VALID;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "WorkflowFormRequest" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "executionId" TEXT NOT NULL,
  "stepId" TEXT NOT NULL,
  "targetType" TEXT NOT NULL,
  "targetUserId" TEXT,
  "targetOrgUnitId" TEXT,
  "title" TEXT,
  "description" TEXT,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "formSchema" JSONB NOT NULL,
  "submissionJson" JSONB,
  "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "submittedAt" TIMESTAMP(3),

  CONSTRAINT "WorkflowFormRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "WorkflowFormRequest_workspaceId_status_idx"
ON "WorkflowFormRequest"("workspaceId", "status");

CREATE INDEX IF NOT EXISTS "WorkflowFormRequest_executionId_idx"
ON "WorkflowFormRequest"("executionId");

CREATE INDEX IF NOT EXISTS "WorkflowFormRequest_stepId_idx"
ON "WorkflowFormRequest"("stepId");

CREATE INDEX IF NOT EXISTS "WorkflowFormRequest_targetUserId_idx"
ON "WorkflowFormRequest"("targetUserId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WorkflowFormRequest_workspaceId_fkey') THEN
    ALTER TABLE "WorkflowFormRequest"
    ADD CONSTRAINT "WorkflowFormRequest_workspaceId_fkey"
    FOREIGN KEY ("workspaceId")
    REFERENCES "Workspace"("id")
    ON DELETE CASCADE
    ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WorkflowFormRequest_executionId_fkey') THEN
    ALTER TABLE "WorkflowFormRequest"
    ADD CONSTRAINT "WorkflowFormRequest_executionId_fkey"
    FOREIGN KEY ("executionId")
    REFERENCES "WorkflowExecution"("id")
    ON DELETE CASCADE
    ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WorkflowFormRequest_stepId_fkey') THEN
    ALTER TABLE "WorkflowFormRequest"
    ADD CONSTRAINT "WorkflowFormRequest_stepId_fkey"
    FOREIGN KEY ("stepId")
    REFERENCES "WorkflowExecutionStep"("id")
    ON DELETE CASCADE
    ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WorkflowFormRequest_targetUserId_fkey') THEN
    ALTER TABLE "WorkflowFormRequest"
    ADD CONSTRAINT "WorkflowFormRequest_targetUserId_fkey"
    FOREIGN KEY ("targetUserId")
    REFERENCES "User"("id")
    ON DELETE SET NULL
    ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WorkflowFormRequest_workspaceId_targetOrgUnitId_fkey') THEN
    ALTER TABLE "WorkflowFormRequest"
    ADD CONSTRAINT "WorkflowFormRequest_workspaceId_targetOrgUnitId_fkey"
    FOREIGN KEY ("workspaceId", "targetOrgUnitId")
    REFERENCES "OrgUnit"("workspaceId", "id")
    ON DELETE SET NULL
    ON UPDATE CASCADE
    NOT VALID;
  END IF;
END $$;
