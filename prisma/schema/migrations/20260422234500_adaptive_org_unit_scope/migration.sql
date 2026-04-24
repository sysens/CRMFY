-- Adaptive org-unit scope migration
-- Non-destructive only:
-- - no DROP TABLE
-- - no DROP COLUMN
-- - no TRUNCATE
-- - no DELETE

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'WorkspaceStructureMode') THEN
    CREATE TYPE "WorkspaceStructureMode" AS ENUM ('FLAT', 'DEPARTMENT_ONLY', 'BRANCH_DEPARTMENT', 'CUSTOM');
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'OrgUnitType') THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_enum AS enum_value
      JOIN pg_type AS enum_type ON enum_type.oid = enum_value.enumtypid
      WHERE enum_type.typname = 'OrgUnitType'
        AND enum_value.enumlabel = 'ROOT'
    ) THEN
      ALTER TYPE "OrgUnitType" ADD VALUE 'ROOT';
    END IF;
  ELSE
    CREATE TYPE "OrgUnitType" AS ENUM ('ROOT', 'BRANCH', 'DEPARTMENT', 'TEAM', 'POSITION', 'CUSTOM');
  END IF;
END $$;

ALTER TABLE "Workspace"
ADD COLUMN IF NOT EXISTS "structureMode" "WorkspaceStructureMode" NOT NULL DEFAULT 'FLAT';

ALTER TABLE "Department"
ALTER COLUMN "branchId" DROP NOT NULL;

ALTER TABLE "Pipeline"
ADD COLUMN IF NOT EXISTS "orgUnitId" TEXT;

ALTER TABLE "Lead"
ADD COLUMN IF NOT EXISTS "orgUnitId" TEXT;

ALTER TABLE "Deal"
ADD COLUMN IF NOT EXISTS "orgUnitId" TEXT;

ALTER TABLE "Task"
ADD COLUMN IF NOT EXISTS "orgUnitId" TEXT;

ALTER TABLE "Conversation"
ADD COLUMN IF NOT EXISTS "orgUnitId" TEXT;

CREATE INDEX IF NOT EXISTS "Pipeline_workspaceId_orgUnitId_idx"
ON "Pipeline"("workspaceId", "orgUnitId");

CREATE INDEX IF NOT EXISTS "Lead_workspaceId_orgUnitId_idx"
ON "Lead"("workspaceId", "orgUnitId");

CREATE INDEX IF NOT EXISTS "Deal_workspaceId_orgUnitId_idx"
ON "Deal"("workspaceId", "orgUnitId");

CREATE INDEX IF NOT EXISTS "Task_workspaceId_orgUnitId_idx"
ON "Task"("workspaceId", "orgUnitId");

CREATE INDEX IF NOT EXISTS "Conversation_workspaceId_orgUnitId_idx"
ON "Conversation"("workspaceId", "orgUnitId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Pipeline_workspaceId_orgUnitId_fkey') THEN
    ALTER TABLE "Pipeline"
    ADD CONSTRAINT "Pipeline_workspaceId_orgUnitId_fkey"
    FOREIGN KEY ("workspaceId", "orgUnitId")
    REFERENCES "OrgUnit"("workspaceId", "id")
    ON DELETE SET NULL
    ON UPDATE CASCADE
    NOT VALID;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Lead_workspaceId_orgUnitId_fkey') THEN
    ALTER TABLE "Lead"
    ADD CONSTRAINT "Lead_workspaceId_orgUnitId_fkey"
    FOREIGN KEY ("workspaceId", "orgUnitId")
    REFERENCES "OrgUnit"("workspaceId", "id")
    ON DELETE SET NULL
    ON UPDATE CASCADE
    NOT VALID;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Deal_workspaceId_orgUnitId_fkey') THEN
    ALTER TABLE "Deal"
    ADD CONSTRAINT "Deal_workspaceId_orgUnitId_fkey"
    FOREIGN KEY ("workspaceId", "orgUnitId")
    REFERENCES "OrgUnit"("workspaceId", "id")
    ON DELETE SET NULL
    ON UPDATE CASCADE
    NOT VALID;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Task_workspaceId_orgUnitId_fkey') THEN
    ALTER TABLE "Task"
    ADD CONSTRAINT "Task_workspaceId_orgUnitId_fkey"
    FOREIGN KEY ("workspaceId", "orgUnitId")
    REFERENCES "OrgUnit"("workspaceId", "id")
    ON DELETE SET NULL
    ON UPDATE CASCADE
    NOT VALID;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Conversation_workspaceId_orgUnitId_fkey') THEN
    ALTER TABLE "Conversation"
    ADD CONSTRAINT "Conversation_workspaceId_orgUnitId_fkey"
    FOREIGN KEY ("workspaceId", "orgUnitId")
    REFERENCES "OrgUnit"("workspaceId", "id")
    ON DELETE SET NULL
    ON UPDATE CASCADE
    NOT VALID;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "OrgUnit_workspaceId_root_unique"
ON "OrgUnit"("workspaceId")
WHERE "type" = 'ROOT';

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
  md5('root:' || w."id"),
  w."id",
  NULL,
  'ROOT'::"OrgUnitType",
  w."name",
  NULL,
  -100,
  true,
  COALESCE(w."createdAt", CURRENT_TIMESTAMP),
  CURRENT_TIMESTAMP
FROM "Workspace" AS w
LEFT JOIN "OrgUnit" AS root_unit
  ON root_unit."workspaceId" = w."id"
 AND root_unit."type" = 'ROOT'::"OrgUnitType"
WHERE root_unit."id" IS NULL;

UPDATE "OrgUnit" AS root_unit
SET
  "name" = w."name",
  "sortOrder" = -100,
  "isActive" = true
FROM "Workspace" AS w
WHERE root_unit."workspaceId" = w."id"
  AND root_unit."type" = 'ROOT'::"OrgUnitType";

UPDATE "OrgUnit" AS unit
SET "parentId" = root_unit."id"
FROM "OrgUnit" AS root_unit
WHERE unit."workspaceId" = root_unit."workspaceId"
  AND root_unit."type" = 'ROOT'::"OrgUnitType"
  AND unit."type" <> 'ROOT'::"OrgUnitType"
  AND unit."parentId" IS NULL;

UPDATE "OrgUnit" AS branch_unit
SET
  "parentId" = root_unit."id",
  "type" = 'BRANCH'::"OrgUnitType"
FROM "Branch" AS branch_record
JOIN "OrgUnit" AS root_unit
  ON root_unit."workspaceId" = branch_record."workspaceId"
 AND root_unit."type" = 'ROOT'::"OrgUnitType"
WHERE branch_unit."id" = branch_record."orgUnitId"
  AND branch_unit."workspaceId" = branch_record."workspaceId";

UPDATE "OrgUnit" AS department_unit
SET
  "parentId" = COALESCE(branch_record."orgUnitId", root_unit."id"),
  "type" = 'DEPARTMENT'::"OrgUnitType"
FROM "Department" AS department_record
JOIN "OrgUnit" AS root_unit
  ON root_unit."workspaceId" = department_record."workspaceId"
 AND root_unit."type" = 'ROOT'::"OrgUnitType"
LEFT JOIN "Branch" AS branch_record
  ON branch_record."workspaceId" = department_record."workspaceId"
 AND branch_record."id" = department_record."branchId"
WHERE department_unit."id" = department_record."orgUnitId"
  AND department_unit."workspaceId" = department_record."workspaceId";

UPDATE "Workspace" AS workspace_record
SET "structureMode" = 'FLAT'::"WorkspaceStructureMode"
WHERE workspace_record."structureMode" IS DISTINCT FROM 'FLAT'::"WorkspaceStructureMode";

UPDATE "Workspace" AS workspace_record
SET "structureMode" = 'DEPARTMENT_ONLY'::"WorkspaceStructureMode"
WHERE workspace_record."name" = 'ÖzPermit';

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
  md5('ozpermit:orgunit:' || department_name.name),
  workspace_record."id",
  root_unit."id",
  'DEPARTMENT'::"OrgUnitType",
  department_name.name,
  NULL,
  department_name.sort_order,
  true,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "Workspace" AS workspace_record
JOIN "OrgUnit" AS root_unit
  ON root_unit."workspaceId" = workspace_record."id"
 AND root_unit."type" = 'ROOT'::"OrgUnitType"
JOIN (
  VALUES
    ('Call Center', 0),
    ('Sotuv', 1),
    ('Hujjatlar', 2)
) AS department_name(name, sort_order)
  ON TRUE
LEFT JOIN "OrgUnit" AS existing_unit
  ON existing_unit."workspaceId" = workspace_record."id"
 AND existing_unit."name" = department_name.name
 AND existing_unit."type" = 'DEPARTMENT'::"OrgUnitType"
WHERE workspace_record."name" = 'ÖzPermit'
  AND existing_unit."id" IS NULL;

INSERT INTO "Department" (
  "id",
  "workspaceId",
  "branchId",
  "orgUnitId",
  "name",
  "createdAt",
  "updatedAt"
)
SELECT
  md5('ozpermit:department:' || org_unit."name"),
  org_unit."workspaceId",
  NULL,
  org_unit."id",
  org_unit."name",
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "OrgUnit" AS org_unit
JOIN "Workspace" AS workspace_record
  ON workspace_record."id" = org_unit."workspaceId"
LEFT JOIN "Department" AS existing_department
  ON existing_department."workspaceId" = org_unit."workspaceId"
 AND existing_department."orgUnitId" = org_unit."id"
WHERE workspace_record."name" = 'ÖzPermit'
  AND org_unit."type" = 'DEPARTMENT'::"OrgUnitType"
  AND org_unit."name" IN ('Call Center', 'Sotuv', 'Hujjatlar')
  AND existing_department."id" IS NULL;

UPDATE "WorkspaceMember" AS member_record
SET "orgUnitId" = COALESCE(
  (
    SELECT department_record."orgUnitId"
    FROM "Department" AS department_record
    WHERE department_record."workspaceId" = member_record."workspaceId"
      AND department_record."id" = member_record."departmentId"
  ),
  (
    SELECT branch_record."orgUnitId"
    FROM "Branch" AS branch_record
    WHERE branch_record."workspaceId" = member_record."workspaceId"
      AND branch_record."id" = member_record."branchId"
  ),
  root_unit."id"
)
FROM "OrgUnit" AS root_unit
WHERE root_unit."workspaceId" = member_record."workspaceId"
  AND root_unit."type" = 'ROOT'::"OrgUnitType"
  AND member_record."orgUnitId" IS NULL;

UPDATE "Pipeline" AS pipeline_record
SET "orgUnitId" = COALESCE(
  (
    SELECT department_record."orgUnitId"
    FROM "Department" AS department_record
    WHERE department_record."workspaceId" = pipeline_record."workspaceId"
      AND department_record."id" = pipeline_record."departmentId"
  ),
  root_unit."id"
)
FROM "OrgUnit" AS root_unit
WHERE root_unit."workspaceId" = pipeline_record."workspaceId"
  AND root_unit."type" = 'ROOT'::"OrgUnitType"
  AND pipeline_record."orgUnitId" IS NULL;

UPDATE "Pipeline" AS pipeline_record
SET
  "orgUnitId" = department_record."orgUnitId",
  "departmentId" = department_record."id"
FROM "Workspace" AS workspace_record
JOIN "Department" AS department_record
  ON department_record."workspaceId" = workspace_record."id"
WHERE pipeline_record."workspaceId" = workspace_record."id"
  AND workspace_record."name" = 'ÖzPermit'
  AND (
    (pipeline_record."name" = '__crmfy_lead_pipeline__' AND department_record."name" = 'Call Center')
    OR
    (pipeline_record."name" = 'Main Pipeline' AND department_record."name" = 'Sotuv')
  );

UPDATE "Lead" AS lead_record
SET "orgUnitId" = COALESCE(
  (
    SELECT owner_membership."orgUnitId"
    FROM "WorkspaceMember" AS owner_membership
    WHERE owner_membership."workspaceId" = lead_record."workspaceId"
      AND owner_membership."userId" = lead_record."ownerId"
  ),
  root_unit."id"
)
FROM "OrgUnit" AS root_unit
WHERE root_unit."workspaceId" = lead_record."workspaceId"
  AND root_unit."type" = 'ROOT'::"OrgUnitType"
  AND lead_record."orgUnitId" IS NULL;

UPDATE "Deal" AS deal_record
SET "orgUnitId" = COALESCE(
  (
    SELECT pipeline_record."orgUnitId"
    FROM "Pipeline" AS pipeline_record
    WHERE pipeline_record."workspaceId" = deal_record."workspaceId"
      AND pipeline_record."id" = deal_record."pipelineId"
  ),
  (
    SELECT owner_membership."orgUnitId"
    FROM "WorkspaceMember" AS owner_membership
    WHERE owner_membership."workspaceId" = deal_record."workspaceId"
      AND owner_membership."userId" = deal_record."ownerId"
  ),
  root_unit."id"
)
FROM "OrgUnit" AS root_unit
WHERE root_unit."workspaceId" = deal_record."workspaceId"
  AND root_unit."type" = 'ROOT'::"OrgUnitType"
  AND deal_record."orgUnitId" IS NULL;

UPDATE "Task" AS task_record
SET "orgUnitId" = COALESCE(
  (
    SELECT deal_record."orgUnitId"
    FROM "Deal" AS deal_record
    WHERE deal_record."workspaceId" = task_record."workspaceId"
      AND deal_record."id" = task_record."dealId"
  ),
  (
    SELECT lead_record."orgUnitId"
    FROM "Lead" AS lead_record
    WHERE lead_record."workspaceId" = task_record."workspaceId"
      AND lead_record."id" = task_record."leadId"
  ),
  (
    SELECT owner_membership."orgUnitId"
    FROM "WorkspaceMember" AS owner_membership
    WHERE owner_membership."workspaceId" = task_record."workspaceId"
      AND owner_membership."userId" = task_record."ownerId"
  ),
  root_unit."id"
)
FROM "OrgUnit" AS root_unit
WHERE root_unit."workspaceId" = task_record."workspaceId"
  AND root_unit."type" = 'ROOT'::"OrgUnitType"
  AND task_record."orgUnitId" IS NULL;

UPDATE "Conversation" AS conversation_record
SET "orgUnitId" = COALESCE(
  (
    SELECT lead_record."orgUnitId"
    FROM "Lead" AS lead_record
    WHERE lead_record."workspaceId" = conversation_record."workspaceId"
      AND lead_record."id" = conversation_record."leadId"
  ),
  (
    SELECT deal_record."orgUnitId"
    FROM "Deal" AS deal_record
    WHERE deal_record."workspaceId" = conversation_record."workspaceId"
      AND deal_record."id" = conversation_record."dealId"
  ),
  (
    SELECT assigned_membership."orgUnitId"
    FROM "WorkspaceMember" AS assigned_membership
    WHERE assigned_membership."workspaceId" = conversation_record."workspaceId"
      AND assigned_membership."userId" = conversation_record."assignedUserId"
  ),
  root_unit."id"
)
FROM "OrgUnit" AS root_unit
WHERE root_unit."workspaceId" = conversation_record."workspaceId"
  AND root_unit."type" = 'ROOT'::"OrgUnitType"
  AND conversation_record."orgUnitId" IS NULL;
