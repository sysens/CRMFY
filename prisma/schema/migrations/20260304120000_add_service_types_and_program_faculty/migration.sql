DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_type t
    JOIN pg_enum e ON t.oid = e.enumtypid
    WHERE t.typname = 'CustomFieldEntityType'
      AND e.enumlabel = 'university'
  ) THEN
    ALTER TYPE "CustomFieldEntityType" ADD VALUE 'university';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "ServiceType" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "isSystem" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "ServiceType_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ServiceType_workspaceId_key_key"
  ON "ServiceType"("workspaceId", "key");

CREATE UNIQUE INDEX IF NOT EXISTS "ServiceType_workspaceId_name_key"
  ON "ServiceType"("workspaceId", "name");

CREATE INDEX IF NOT EXISTS "ServiceType_workspaceId_idx"
  ON "ServiceType"("workspaceId");

ALTER TABLE "ServiceType"
  ADD CONSTRAINT "ServiceType_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "ServiceType" ("id", "workspaceId", "key", "name", "isSystem")
SELECT
  'st_' || substr(md5(w."id" || ':' || seed."key"), 1, 24),
  w."id",
  seed."key",
  seed."name",
  true
FROM "Workspace" AS w
CROSS JOIN (
  VALUES
    ('general', 'Umumiy'),
    ('university', 'Universitet'),
    ('visa', 'Viza')
) AS seed("key", "name")
ON CONFLICT ("workspaceId", "key") DO NOTHING;

ALTER TABLE "CustomFieldDefinition"
  ADD COLUMN IF NOT EXISTS "serviceTypeId" TEXT;

UPDATE "CustomFieldDefinition" AS cfd
SET "serviceTypeId" = st."id"
FROM "ServiceType" AS st
WHERE cfd."workspaceId" = st."workspaceId"
  AND st."key" = 'general'
  AND cfd."serviceTypeId" IS NULL;

ALTER TABLE "CustomFieldDefinition"
  ALTER COLUMN "serviceTypeId" SET NOT NULL;

ALTER TABLE "CustomFieldDefinition"
  ADD CONSTRAINT "CustomFieldDefinition_serviceTypeId_fkey"
  FOREIGN KEY ("serviceTypeId") REFERENCES "ServiceType"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

DROP INDEX IF EXISTS "CustomFieldDefinition_workspaceId_entityType_key_key";

CREATE UNIQUE INDEX IF NOT EXISTS "CustomFieldDefinition_workspaceId_entityType_serviceTypeId_key_key"
  ON "CustomFieldDefinition"("workspaceId", "entityType", "serviceTypeId", "key");

CREATE INDEX IF NOT EXISTS "CustomFieldDefinition_workspaceId_serviceTypeId_idx"
  ON "CustomFieldDefinition"("workspaceId", "serviceTypeId");

ALTER TABLE "Program"
  ADD COLUMN IF NOT EXISTS "facultyId" TEXT;

CREATE INDEX IF NOT EXISTS "Program_facultyId_idx"
  ON "Program"("facultyId");

ALTER TABLE "Program"
  ADD CONSTRAINT "Program_facultyId_fkey"
  FOREIGN KEY ("facultyId") REFERENCES "Faculty"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
