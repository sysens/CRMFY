-- Enforce workspace-scoped relations for CRM and education models.
-- Strategy:
-- 1. Add missing workspaceId columns as nullable.
-- 2. Backfill from parent relations.
-- 3. Abort if any row cannot be backfilled safely.
-- 4. Add composite unique indexes and replace single-column foreign keys.

ALTER TABLE "Faculty" ADD COLUMN IF NOT EXISTS "workspaceId" TEXT;
ALTER TABLE "Program" ADD COLUMN IF NOT EXISTS "workspaceId" TEXT;
ALTER TABLE "ApplicationPayment" ADD COLUMN IF NOT EXISTS "workspaceId" TEXT;
ALTER TABLE "VisaApplication" ADD COLUMN IF NOT EXISTS "workspaceId" TEXT;
ALTER TABLE "ApplicationDeadline" ADD COLUMN IF NOT EXISTS "workspaceId" TEXT;

UPDATE "Faculty" AS f
SET "workspaceId" = u."workspaceId"
FROM "University" AS u
WHERE f."workspaceId" IS NULL
  AND f."universityId" = u."id";

UPDATE "Program" AS p
SET "workspaceId" = u."workspaceId"
FROM "University" AS u
WHERE p."workspaceId" IS NULL
  AND p."universityId" = u."id";

UPDATE "ApplicationPayment" AS ap
SET "workspaceId" = a."workspaceId"
FROM "Application" AS a
WHERE ap."workspaceId" IS NULL
  AND ap."applicationId" = a."id";

UPDATE "VisaApplication" AS va
SET "workspaceId" = a."workspaceId"
FROM "Application" AS a
WHERE va."workspaceId" IS NULL
  AND va."applicationId" = a."id";

UPDATE "ApplicationDeadline" AS ad
SET "workspaceId" = a."workspaceId"
FROM "Application" AS a
WHERE ad."workspaceId" IS NULL
  AND ad."applicationId" = a."id";

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Faculty" WHERE "workspaceId" IS NULL) THEN
    RAISE EXCEPTION 'Workspace backfill failed for Faculty';
  END IF;
  IF EXISTS (SELECT 1 FROM "Program" WHERE "workspaceId" IS NULL) THEN
    RAISE EXCEPTION 'Workspace backfill failed for Program';
  END IF;
  IF EXISTS (SELECT 1 FROM "ApplicationPayment" WHERE "workspaceId" IS NULL) THEN
    RAISE EXCEPTION 'Workspace backfill failed for ApplicationPayment';
  END IF;
  IF EXISTS (SELECT 1 FROM "VisaApplication" WHERE "workspaceId" IS NULL) THEN
    RAISE EXCEPTION 'Workspace backfill failed for VisaApplication';
  END IF;
  IF EXISTS (SELECT 1 FROM "ApplicationDeadline" WHERE "workspaceId" IS NULL) THEN
    RAISE EXCEPTION 'Workspace backfill failed for ApplicationDeadline';
  END IF;
END $$;

ALTER TABLE "Faculty" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "Program" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "ApplicationPayment" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "VisaApplication" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "ApplicationDeadline" ALTER COLUMN "workspaceId" SET NOT NULL;

DROP INDEX IF EXISTS "ApplicationDeadline_applicationId_idx";
DROP INDEX IF EXISTS "ApplicationPayment_applicationId_idx";
DROP INDEX IF EXISTS "Faculty_universityId_idx";
DROP INDEX IF EXISTS "Program_facultyId_idx";
DROP INDEX IF EXISTS "Program_universityId_idx";

CREATE UNIQUE INDEX IF NOT EXISTS "Application_workspaceId_id_key" ON "Application"("workspaceId", "id");
CREATE UNIQUE INDEX IF NOT EXISTS "Contact_workspaceId_id_key" ON "Contact"("workspaceId", "id");
CREATE UNIQUE INDEX IF NOT EXISTS "Deal_workspaceId_id_key" ON "Deal"("workspaceId", "id");
CREATE UNIQUE INDEX IF NOT EXISTS "Faculty_workspaceId_id_key" ON "Faculty"("workspaceId", "id");
CREATE UNIQUE INDEX IF NOT EXISTS "Lead_workspaceId_id_key" ON "Lead"("workspaceId", "id");
CREATE UNIQUE INDEX IF NOT EXISTS "LeadSource_workspaceId_id_key" ON "LeadSource"("workspaceId", "id");
CREATE UNIQUE INDEX IF NOT EXISTS "Pipeline_workspaceId_id_key" ON "Pipeline"("workspaceId", "id");
CREATE UNIQUE INDEX IF NOT EXISTS "Program_workspaceId_id_key" ON "Program"("workspaceId", "id");
CREATE UNIQUE INDEX IF NOT EXISTS "ServiceType_workspaceId_id_key" ON "ServiceType"("workspaceId", "id");
CREATE UNIQUE INDEX IF NOT EXISTS "Stage_workspaceId_id_key" ON "Stage"("workspaceId", "id");
CREATE UNIQUE INDEX IF NOT EXISTS "University_workspaceId_id_key" ON "University"("workspaceId", "id");
CREATE UNIQUE INDEX IF NOT EXISTS "VisaApplication_workspaceId_applicationId_key" ON "VisaApplication"("workspaceId", "applicationId");

CREATE INDEX IF NOT EXISTS "Faculty_workspaceId_universityId_idx" ON "Faculty"("workspaceId", "universityId");
CREATE INDEX IF NOT EXISTS "Program_workspaceId_universityId_idx" ON "Program"("workspaceId", "universityId");
CREATE INDEX IF NOT EXISTS "Program_workspaceId_facultyId_idx" ON "Program"("workspaceId", "facultyId");
CREATE INDEX IF NOT EXISTS "ApplicationPayment_workspaceId_applicationId_idx" ON "ApplicationPayment"("workspaceId", "applicationId");
CREATE INDEX IF NOT EXISTS "ApplicationDeadline_workspaceId_applicationId_idx" ON "ApplicationDeadline"("workspaceId", "applicationId");

ALTER TABLE "Application" DROP CONSTRAINT IF EXISTS "Application_contactId_fkey";
ALTER TABLE "Application" DROP CONSTRAINT IF EXISTS "Application_dealId_fkey";
ALTER TABLE "Application" DROP CONSTRAINT IF EXISTS "Application_programId_fkey";
ALTER TABLE "Application" DROP CONSTRAINT IF EXISTS "Application_universityId_fkey";
ALTER TABLE "ApplicationDeadline" DROP CONSTRAINT IF EXISTS "ApplicationDeadline_applicationId_fkey";
ALTER TABLE "ApplicationPayment" DROP CONSTRAINT IF EXISTS "ApplicationPayment_applicationId_fkey";
ALTER TABLE "Contact" DROP CONSTRAINT IF EXISTS "Contact_facultyId_fkey";
ALTER TABLE "Contact" DROP CONSTRAINT IF EXISTS "Contact_programId_fkey";
ALTER TABLE "Contact" DROP CONSTRAINT IF EXISTS "Contact_serviceTypeId_fkey";
ALTER TABLE "Contact" DROP CONSTRAINT IF EXISTS "Contact_universityId_fkey";
ALTER TABLE "Deal" DROP CONSTRAINT IF EXISTS "Deal_contactId_fkey";
ALTER TABLE "Deal" DROP CONSTRAINT IF EXISTS "Deal_facultyId_fkey";
ALTER TABLE "Deal" DROP CONSTRAINT IF EXISTS "Deal_leadId_fkey";
ALTER TABLE "Deal" DROP CONSTRAINT IF EXISTS "Deal_leadSourceId_fkey";
ALTER TABLE "Deal" DROP CONSTRAINT IF EXISTS "Deal_pipelineId_fkey";
ALTER TABLE "Deal" DROP CONSTRAINT IF EXISTS "Deal_programId_fkey";
ALTER TABLE "Deal" DROP CONSTRAINT IF EXISTS "Deal_serviceTypeId_fkey";
ALTER TABLE "Deal" DROP CONSTRAINT IF EXISTS "Deal_stageId_fkey";
ALTER TABLE "Deal" DROP CONSTRAINT IF EXISTS "Deal_universityId_fkey";
ALTER TABLE "Faculty" DROP CONSTRAINT IF EXISTS "Faculty_universityId_fkey";
ALTER TABLE "Lead" DROP CONSTRAINT IF EXISTS "Lead_contactId_fkey";
ALTER TABLE "Lead" DROP CONSTRAINT IF EXISTS "Lead_facultyId_fkey";
ALTER TABLE "Lead" DROP CONSTRAINT IF EXISTS "Lead_leadSourceId_fkey";
ALTER TABLE "Lead" DROP CONSTRAINT IF EXISTS "Lead_programId_fkey";
ALTER TABLE "Lead" DROP CONSTRAINT IF EXISTS "Lead_serviceTypeId_fkey";
ALTER TABLE "Lead" DROP CONSTRAINT IF EXISTS "Lead_universityId_fkey";
ALTER TABLE "Program" DROP CONSTRAINT IF EXISTS "Program_facultyId_fkey";
ALTER TABLE "Program" DROP CONSTRAINT IF EXISTS "Program_universityId_fkey";
ALTER TABLE "Stage" DROP CONSTRAINT IF EXISTS "Stage_pipelineId_fkey";
ALTER TABLE "VisaApplication" DROP CONSTRAINT IF EXISTS "VisaApplication_applicationId_fkey";

ALTER TABLE "Contact"
  ADD CONSTRAINT "Contact_workspaceId_serviceTypeId_fkey"
  FOREIGN KEY ("workspaceId", "serviceTypeId") REFERENCES "ServiceType"("workspaceId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Contact"
  ADD CONSTRAINT "Contact_workspaceId_universityId_fkey"
  FOREIGN KEY ("workspaceId", "universityId") REFERENCES "University"("workspaceId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Contact"
  ADD CONSTRAINT "Contact_workspaceId_facultyId_fkey"
  FOREIGN KEY ("workspaceId", "facultyId") REFERENCES "Faculty"("workspaceId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Contact"
  ADD CONSTRAINT "Contact_workspaceId_programId_fkey"
  FOREIGN KEY ("workspaceId", "programId") REFERENCES "Program"("workspaceId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Stage"
  ADD CONSTRAINT "Stage_workspaceId_pipelineId_fkey"
  FOREIGN KEY ("workspaceId", "pipelineId") REFERENCES "Pipeline"("workspaceId", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Deal"
  ADD CONSTRAINT "Deal_workspaceId_contactId_fkey"
  FOREIGN KEY ("workspaceId", "contactId") REFERENCES "Contact"("workspaceId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Deal"
  ADD CONSTRAINT "Deal_workspaceId_serviceTypeId_fkey"
  FOREIGN KEY ("workspaceId", "serviceTypeId") REFERENCES "ServiceType"("workspaceId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Deal"
  ADD CONSTRAINT "Deal_workspaceId_universityId_fkey"
  FOREIGN KEY ("workspaceId", "universityId") REFERENCES "University"("workspaceId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Deal"
  ADD CONSTRAINT "Deal_workspaceId_facultyId_fkey"
  FOREIGN KEY ("workspaceId", "facultyId") REFERENCES "Faculty"("workspaceId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Deal"
  ADD CONSTRAINT "Deal_workspaceId_programId_fkey"
  FOREIGN KEY ("workspaceId", "programId") REFERENCES "Program"("workspaceId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Deal"
  ADD CONSTRAINT "Deal_workspaceId_leadId_fkey"
  FOREIGN KEY ("workspaceId", "leadId") REFERENCES "Lead"("workspaceId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Deal"
  ADD CONSTRAINT "Deal_workspaceId_leadSourceId_fkey"
  FOREIGN KEY ("workspaceId", "leadSourceId") REFERENCES "LeadSource"("workspaceId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Deal"
  ADD CONSTRAINT "Deal_workspaceId_pipelineId_fkey"
  FOREIGN KEY ("workspaceId", "pipelineId") REFERENCES "Pipeline"("workspaceId", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Deal"
  ADD CONSTRAINT "Deal_workspaceId_stageId_fkey"
  FOREIGN KEY ("workspaceId", "stageId") REFERENCES "Stage"("workspaceId", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Lead"
  ADD CONSTRAINT "Lead_workspaceId_leadSourceId_fkey"
  FOREIGN KEY ("workspaceId", "leadSourceId") REFERENCES "LeadSource"("workspaceId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Lead"
  ADD CONSTRAINT "Lead_workspaceId_serviceTypeId_fkey"
  FOREIGN KEY ("workspaceId", "serviceTypeId") REFERENCES "ServiceType"("workspaceId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Lead"
  ADD CONSTRAINT "Lead_workspaceId_universityId_fkey"
  FOREIGN KEY ("workspaceId", "universityId") REFERENCES "University"("workspaceId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Lead"
  ADD CONSTRAINT "Lead_workspaceId_facultyId_fkey"
  FOREIGN KEY ("workspaceId", "facultyId") REFERENCES "Faculty"("workspaceId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Lead"
  ADD CONSTRAINT "Lead_workspaceId_programId_fkey"
  FOREIGN KEY ("workspaceId", "programId") REFERENCES "Program"("workspaceId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Lead"
  ADD CONSTRAINT "Lead_workspaceId_contactId_fkey"
  FOREIGN KEY ("workspaceId", "contactId") REFERENCES "Contact"("workspaceId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Faculty"
  ADD CONSTRAINT "Faculty_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Faculty"
  ADD CONSTRAINT "Faculty_workspaceId_universityId_fkey"
  FOREIGN KEY ("workspaceId", "universityId") REFERENCES "University"("workspaceId", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Program"
  ADD CONSTRAINT "Program_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Program"
  ADD CONSTRAINT "Program_workspaceId_universityId_fkey"
  FOREIGN KEY ("workspaceId", "universityId") REFERENCES "University"("workspaceId", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Program"
  ADD CONSTRAINT "Program_workspaceId_facultyId_fkey"
  FOREIGN KEY ("workspaceId", "facultyId") REFERENCES "Faculty"("workspaceId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Application"
  ADD CONSTRAINT "Application_workspaceId_contactId_fkey"
  FOREIGN KEY ("workspaceId", "contactId") REFERENCES "Contact"("workspaceId", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Application"
  ADD CONSTRAINT "Application_workspaceId_universityId_fkey"
  FOREIGN KEY ("workspaceId", "universityId") REFERENCES "University"("workspaceId", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Application"
  ADD CONSTRAINT "Application_workspaceId_programId_fkey"
  FOREIGN KEY ("workspaceId", "programId") REFERENCES "Program"("workspaceId", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Application"
  ADD CONSTRAINT "Application_workspaceId_dealId_fkey"
  FOREIGN KEY ("workspaceId", "dealId") REFERENCES "Deal"("workspaceId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ApplicationPayment"
  ADD CONSTRAINT "ApplicationPayment_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ApplicationPayment"
  ADD CONSTRAINT "ApplicationPayment_workspaceId_applicationId_fkey"
  FOREIGN KEY ("workspaceId", "applicationId") REFERENCES "Application"("workspaceId", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "VisaApplication"
  ADD CONSTRAINT "VisaApplication_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "VisaApplication"
  ADD CONSTRAINT "VisaApplication_workspaceId_applicationId_fkey"
  FOREIGN KEY ("workspaceId", "applicationId") REFERENCES "Application"("workspaceId", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ApplicationDeadline"
  ADD CONSTRAINT "ApplicationDeadline_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ApplicationDeadline"
  ADD CONSTRAINT "ApplicationDeadline_workspaceId_applicationId_fkey"
  FOREIGN KEY ("workspaceId", "applicationId") REFERENCES "Application"("workspaceId", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;
