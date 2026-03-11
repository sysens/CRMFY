ALTER TABLE "Department"
ADD COLUMN IF NOT EXISTS "workspaceId" TEXT;

UPDATE "Department" AS d
SET "workspaceId" = b."workspaceId"
FROM "Branch" AS b
WHERE d."branchId" = b."id"
  AND (
    d."workspaceId" IS NULL
    OR d."workspaceId" <> b."workspaceId"
  );

DELETE FROM "Department"
WHERE "workspaceId" IS NULL;

ALTER TABLE "Department"
ALTER COLUMN "workspaceId" SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "Branch_workspaceId_id_key"
ON "Branch"("workspaceId", "id");

CREATE UNIQUE INDEX IF NOT EXISTS "Department_workspaceId_id_key"
ON "Department"("workspaceId", "id");

CREATE UNIQUE INDEX IF NOT EXISTS "AutomationRule_workspaceId_id_key"
ON "AutomationRule"("workspaceId", "id");

CREATE UNIQUE INDEX IF NOT EXISTS "Webform_workspaceId_id_key"
ON "Webform"("workspaceId", "id");

CREATE UNIQUE INDEX IF NOT EXISTS "CustomFieldDefinition_workspaceId_id_key"
ON "CustomFieldDefinition"("workspaceId", "id");

CREATE INDEX IF NOT EXISTS "Department_workspaceId_branchId_idx"
ON "Department"("workspaceId", "branchId");

CREATE INDEX IF NOT EXISTS "WorkspaceMember_workspaceId_branchId_idx"
ON "WorkspaceMember"("workspaceId", "branchId");

CREATE INDEX IF NOT EXISTS "WorkspaceMember_workspaceId_departmentId_idx"
ON "WorkspaceMember"("workspaceId", "departmentId");

CREATE INDEX IF NOT EXISTS "AutomationRule_workspaceId_pipelineId_idx"
ON "AutomationRule"("workspaceId", "pipelineId");

CREATE INDEX IF NOT EXISTS "AutomationRule_workspaceId_stageId_idx"
ON "AutomationRule"("workspaceId", "stageId");

CREATE INDEX IF NOT EXISTS "AutomationAction_workspaceId_ruleId_idx"
ON "AutomationAction"("workspaceId", "ruleId");

CREATE INDEX IF NOT EXISTS "WebformSubmission_workspaceId_webformId_idx"
ON "WebformSubmission"("workspaceId", "webformId");

CREATE INDEX IF NOT EXISTS "CustomFieldValue_workspaceId_fieldId_idx"
ON "CustomFieldValue"("workspaceId", "fieldId");

UPDATE "Contact" AS c
SET "branchId" = NULL
FROM "Branch" AS b
WHERE c."branchId" = b."id"
  AND c."workspaceId" <> b."workspaceId";

UPDATE "Deal" AS d
SET "branchId" = NULL
FROM "Branch" AS b
WHERE d."branchId" = b."id"
  AND d."workspaceId" <> b."workspaceId";

UPDATE "Task" AS t
SET "branchId" = NULL
FROM "Branch" AS b
WHERE t."branchId" = b."id"
  AND t."workspaceId" <> b."workspaceId";

UPDATE "WorkspaceMember" AS wm
SET "branchId" = NULL
FROM "Branch" AS b
WHERE wm."branchId" = b."id"
  AND wm."workspaceId" <> b."workspaceId";

UPDATE "WorkspaceMember" AS wm
SET "departmentId" = NULL
FROM "Department" AS d
WHERE wm."departmentId" = d."id"
  AND (
    wm."workspaceId" <> d."workspaceId"
    OR (
      wm."branchId" IS NOT NULL
      AND wm."branchId" <> d."branchId"
    )
  );

UPDATE "AutomationRule" AS ar
SET "pipelineId" = NULL
FROM "Pipeline" AS p
WHERE ar."pipelineId" = p."id"
  AND ar."workspaceId" <> p."workspaceId";

UPDATE "AutomationRule" AS ar
SET "stageId" = NULL
FROM "Stage" AS s
WHERE ar."stageId" = s."id"
  AND ar."workspaceId" <> s."workspaceId";

DELETE FROM "AutomationAction" AS aa
USING "AutomationRule" AS ar
WHERE aa."ruleId" = ar."id"
  AND aa."workspaceId" <> ar."workspaceId";

DELETE FROM "WebformSubmission" AS ws
USING "Webform" AS w
WHERE ws."webformId" = w."id"
  AND ws."workspaceId" <> w."workspaceId";

DELETE FROM "CustomFieldValue" AS cfv
USING "CustomFieldDefinition" AS cfd
WHERE cfv."fieldId" = cfd."id"
  AND cfv."workspaceId" <> cfd."workspaceId";

ALTER TABLE "Department" DROP CONSTRAINT IF EXISTS "Department_branchId_fkey";
ALTER TABLE "Department" DROP CONSTRAINT IF EXISTS "Department_workspaceId_fkey";
ALTER TABLE "WorkspaceMember" DROP CONSTRAINT IF EXISTS "WorkspaceMember_branchId_fkey";
ALTER TABLE "WorkspaceMember" DROP CONSTRAINT IF EXISTS "WorkspaceMember_departmentId_fkey";
ALTER TABLE "Contact" DROP CONSTRAINT IF EXISTS "Contact_branchId_fkey";
ALTER TABLE "Deal" DROP CONSTRAINT IF EXISTS "Deal_branchId_fkey";
ALTER TABLE "Task" DROP CONSTRAINT IF EXISTS "Task_branchId_fkey";
ALTER TABLE "AutomationRule" DROP CONSTRAINT IF EXISTS "AutomationRule_pipelineId_fkey";
ALTER TABLE "AutomationRule" DROP CONSTRAINT IF EXISTS "AutomationRule_stageId_fkey";
ALTER TABLE "AutomationAction" DROP CONSTRAINT IF EXISTS "AutomationAction_ruleId_fkey";
ALTER TABLE "WebformSubmission" DROP CONSTRAINT IF EXISTS "WebformSubmission_webformId_fkey";
ALTER TABLE "CustomFieldValue" DROP CONSTRAINT IF EXISTS "CustomFieldValue_fieldId_fkey";

ALTER TABLE "Department"
ADD CONSTRAINT "Department_workspaceId_fkey"
FOREIGN KEY ("workspaceId")
REFERENCES "Workspace"("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "Department"
ADD CONSTRAINT "Department_workspaceId_branchId_fkey"
FOREIGN KEY ("workspaceId", "branchId")
REFERENCES "Branch"("workspaceId", "id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "WorkspaceMember"
ADD CONSTRAINT "WorkspaceMember_workspaceId_branchId_fkey"
FOREIGN KEY ("workspaceId", "branchId")
REFERENCES "Branch"("workspaceId", "id")
ON DELETE SET NULL
ON UPDATE CASCADE;

ALTER TABLE "WorkspaceMember"
ADD CONSTRAINT "WorkspaceMember_workspaceId_departmentId_fkey"
FOREIGN KEY ("workspaceId", "departmentId")
REFERENCES "Department"("workspaceId", "id")
ON DELETE SET NULL
ON UPDATE CASCADE;

ALTER TABLE "Contact"
ADD CONSTRAINT "Contact_workspaceId_branchId_fkey"
FOREIGN KEY ("workspaceId", "branchId")
REFERENCES "Branch"("workspaceId", "id")
ON DELETE SET NULL
ON UPDATE CASCADE;

ALTER TABLE "Deal"
ADD CONSTRAINT "Deal_workspaceId_branchId_fkey"
FOREIGN KEY ("workspaceId", "branchId")
REFERENCES "Branch"("workspaceId", "id")
ON DELETE SET NULL
ON UPDATE CASCADE;

ALTER TABLE "Task"
ADD CONSTRAINT "Task_workspaceId_branchId_fkey"
FOREIGN KEY ("workspaceId", "branchId")
REFERENCES "Branch"("workspaceId", "id")
ON DELETE SET NULL
ON UPDATE CASCADE;

ALTER TABLE "AutomationRule"
ADD CONSTRAINT "AutomationRule_workspaceId_pipelineId_fkey"
FOREIGN KEY ("workspaceId", "pipelineId")
REFERENCES "Pipeline"("workspaceId", "id")
ON DELETE SET NULL
ON UPDATE CASCADE;

ALTER TABLE "AutomationRule"
ADD CONSTRAINT "AutomationRule_workspaceId_stageId_fkey"
FOREIGN KEY ("workspaceId", "stageId")
REFERENCES "Stage"("workspaceId", "id")
ON DELETE SET NULL
ON UPDATE CASCADE;

ALTER TABLE "AutomationAction"
ADD CONSTRAINT "AutomationAction_workspaceId_ruleId_fkey"
FOREIGN KEY ("workspaceId", "ruleId")
REFERENCES "AutomationRule"("workspaceId", "id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "WebformSubmission"
ADD CONSTRAINT "WebformSubmission_workspaceId_webformId_fkey"
FOREIGN KEY ("workspaceId", "webformId")
REFERENCES "Webform"("workspaceId", "id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "CustomFieldValue"
ADD CONSTRAINT "CustomFieldValue_workspaceId_fieldId_fkey"
FOREIGN KEY ("workspaceId", "fieldId")
REFERENCES "CustomFieldDefinition"("workspaceId", "id")
ON DELETE CASCADE
ON UPDATE CASCADE;
