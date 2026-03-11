-- Harden workspace-scoped relations and allow recreation after soft delete.

-- 1. Relax soft-delete uniqueness rules so deleted rows do not block recreation.
DO $$
DECLARE constraint_name text;
BEGIN
  SELECT con.conname INTO constraint_name
  FROM pg_constraint con
  JOIN pg_class rel ON rel.oid = con.conrelid
  WHERE rel.relname = 'Contact'
    AND con.contype = 'u'
    AND pg_get_constraintdef(con.oid) LIKE '%("workspaceId", "email")%';

  IF constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE "Contact" DROP CONSTRAINT %I', constraint_name);
  END IF;
END $$;

DO $$
DECLARE constraint_name text;
BEGIN
  SELECT con.conname INTO constraint_name
  FROM pg_constraint con
  JOIN pg_class rel ON rel.oid = con.conrelid
  WHERE rel.relname = 'Contact'
    AND con.contype = 'u'
    AND pg_get_constraintdef(con.oid) LIKE '%("workspaceId", "phone")%';

  IF constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE "Contact" DROP CONSTRAINT %I', constraint_name);
  END IF;
END $$;

DO $$
DECLARE constraint_name text;
BEGIN
  SELECT con.conname INTO constraint_name
  FROM pg_constraint con
  JOIN pg_class rel ON rel.oid = con.conrelid
  WHERE rel.relname = 'LeadSource'
    AND con.contype = 'u'
    AND pg_get_constraintdef(con.oid) LIKE '%("workspaceId", "slug")%';

  IF constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE "LeadSource" DROP CONSTRAINT %I', constraint_name);
  END IF;
END $$;

DO $$
DECLARE constraint_name text;
BEGIN
  SELECT con.conname INTO constraint_name
  FROM pg_constraint con
  JOIN pg_class rel ON rel.oid = con.conrelid
  WHERE rel.relname = 'CustomFieldDefinition'
    AND con.contype = 'u'
    AND pg_get_constraintdef(con.oid) LIKE '%("workspaceId", "entityType", "serviceTypeId", "key")%';

  IF constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE "CustomFieldDefinition" DROP CONSTRAINT %I', constraint_name);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "Contact_workspace_email_active_key"
  ON "Contact" ("workspaceId", "email")
  WHERE "deletedAt" IS NULL AND "email" IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "Contact_workspace_phone_active_key"
  ON "Contact" ("workspaceId", "phone")
  WHERE "deletedAt" IS NULL AND "phone" IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "LeadSource_workspace_slug_active_key"
  ON "LeadSource" ("workspaceId", "slug")
  WHERE "deletedAt" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "CustomFieldDefinition_workspace_entity_service_key_active"
  ON "CustomFieldDefinition" ("workspaceId", "entityType", "serviceTypeId", "key")
  WHERE "deletedAt" IS NULL;

-- 2. Add workspace scope to VisaEvent and backfill it from the parent application.
ALTER TABLE "VisaEvent"
  ADD COLUMN IF NOT EXISTS "workspaceId" TEXT;

UPDATE "VisaEvent" ve
SET "workspaceId" = va."workspaceId"
FROM "VisaApplication" va
WHERE ve."visaApplicationId" = va."id"
  AND (ve."workspaceId" IS NULL OR ve."workspaceId" <> va."workspaceId");

DELETE FROM "VisaEvent"
WHERE "workspaceId" IS NULL;

ALTER TABLE "VisaEvent"
  ALTER COLUMN "workspaceId" SET NOT NULL;

CREATE INDEX IF NOT EXISTS "VisaEvent_workspaceId_visaApplicationId_idx"
  ON "VisaEvent" ("workspaceId", "visaApplicationId");

CREATE UNIQUE INDEX IF NOT EXISTS "VisaApplication_workspaceId_id_key"
  ON "VisaApplication" ("workspaceId", "id");

ALTER TABLE "VisaEvent" DROP CONSTRAINT IF EXISTS "VisaEvent_visaApplicationId_fkey";
ALTER TABLE "VisaEvent"
  ADD CONSTRAINT "VisaEvent_workspaceId_visaApplicationId_fkey"
  FOREIGN KEY ("workspaceId", "visaApplicationId")
  REFERENCES "VisaApplication" ("workspaceId", "id")
  ON DELETE CASCADE
  ON UPDATE CASCADE;

-- 3. Normalize inconsistent workspace links before enforcing composite foreign keys.
DELETE FROM "ContactIdentity" ci
WHERE NOT EXISTS (
  SELECT 1
  FROM "Contact" c
  WHERE c."id" = ci."contactId"
    AND c."workspaceId" = ci."workspaceId"
);

UPDATE "Conversation" conv
SET "contactId" = NULL
WHERE "contactId" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM "Contact" c
    WHERE c."id" = conv."contactId"
      AND c."workspaceId" = conv."workspaceId"
  );

UPDATE "Conversation" conv
SET "dealId" = NULL
WHERE "dealId" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM "Deal" d
    WHERE d."id" = conv."dealId"
      AND d."workspaceId" = conv."workspaceId"
  );

UPDATE "Conversation" conv
SET "leadId" = NULL
WHERE "leadId" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM "Lead" l
    WHERE l."id" = conv."leadId"
      AND l."workspaceId" = conv."workspaceId"
  );

UPDATE "Task" t
SET "contactId" = NULL
WHERE "contactId" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM "Contact" c
    WHERE c."id" = t."contactId"
      AND c."workspaceId" = t."workspaceId"
  );

UPDATE "Task" t
SET "dealId" = NULL
WHERE "dealId" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM "Deal" d
    WHERE d."id" = t."dealId"
      AND d."workspaceId" = t."workspaceId"
  );

UPDATE "Task" t
SET "leadId" = NULL
WHERE "leadId" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM "Lead" l
    WHERE l."id" = t."leadId"
      AND l."workspaceId" = t."workspaceId"
  );

UPDATE "Note" n
SET "contactId" = NULL
WHERE "contactId" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM "Contact" c
    WHERE c."id" = n."contactId"
      AND c."workspaceId" = n."workspaceId"
  );

UPDATE "Note" n
SET "dealId" = NULL
WHERE "dealId" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM "Deal" d
    WHERE d."id" = n."dealId"
      AND d."workspaceId" = n."workspaceId"
  );

UPDATE "Note" n
SET "leadId" = NULL
WHERE "leadId" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM "Lead" l
    WHERE l."id" = n."leadId"
      AND l."workspaceId" = n."workspaceId"
  );

UPDATE "InternalMessage" im
SET "contactId" = NULL
WHERE "contactId" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM "Contact" c
    WHERE c."id" = im."contactId"
      AND c."workspaceId" = im."workspaceId"
  );

UPDATE "InternalMessage" im
SET "dealId" = NULL
WHERE "dealId" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM "Deal" d
    WHERE d."id" = im."dealId"
      AND d."workspaceId" = im."workspaceId"
  );

UPDATE "InternalMessage" im
SET "leadId" = NULL
WHERE "leadId" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM "Lead" l
    WHERE l."id" = im."leadId"
      AND l."workspaceId" = im."workspaceId"
  );

-- 4. Replace bare foreign keys with workspace-aware composite keys where the model already stores workspaceId.
ALTER TABLE "ContactIdentity" DROP CONSTRAINT IF EXISTS "ContactIdentity_contactId_fkey";
ALTER TABLE "ContactIdentity"
  ADD CONSTRAINT "ContactIdentity_workspaceId_contactId_fkey"
  FOREIGN KEY ("workspaceId", "contactId")
  REFERENCES "Contact" ("workspaceId", "id")
  ON DELETE CASCADE
  ON UPDATE CASCADE;

ALTER TABLE "Conversation" DROP CONSTRAINT IF EXISTS "Conversation_contactId_fkey";
ALTER TABLE "Conversation" DROP CONSTRAINT IF EXISTS "Conversation_dealId_fkey";
ALTER TABLE "Conversation" DROP CONSTRAINT IF EXISTS "Conversation_leadId_fkey";
ALTER TABLE "Conversation"
  ADD CONSTRAINT "Conversation_workspaceId_contactId_fkey"
  FOREIGN KEY ("workspaceId", "contactId")
  REFERENCES "Contact" ("workspaceId", "id")
  ON DELETE RESTRICT
  ON UPDATE CASCADE;
ALTER TABLE "Conversation"
  ADD CONSTRAINT "Conversation_workspaceId_dealId_fkey"
  FOREIGN KEY ("workspaceId", "dealId")
  REFERENCES "Deal" ("workspaceId", "id")
  ON DELETE RESTRICT
  ON UPDATE CASCADE;
ALTER TABLE "Conversation"
  ADD CONSTRAINT "Conversation_workspaceId_leadId_fkey"
  FOREIGN KEY ("workspaceId", "leadId")
  REFERENCES "Lead" ("workspaceId", "id")
  ON DELETE RESTRICT
  ON UPDATE CASCADE;

ALTER TABLE "Task" DROP CONSTRAINT IF EXISTS "Task_contactId_fkey";
ALTER TABLE "Task" DROP CONSTRAINT IF EXISTS "Task_dealId_fkey";
ALTER TABLE "Task" DROP CONSTRAINT IF EXISTS "Task_leadId_fkey";
ALTER TABLE "Task"
  ADD CONSTRAINT "Task_workspaceId_contactId_fkey"
  FOREIGN KEY ("workspaceId", "contactId")
  REFERENCES "Contact" ("workspaceId", "id")
  ON DELETE RESTRICT
  ON UPDATE CASCADE;
ALTER TABLE "Task"
  ADD CONSTRAINT "Task_workspaceId_dealId_fkey"
  FOREIGN KEY ("workspaceId", "dealId")
  REFERENCES "Deal" ("workspaceId", "id")
  ON DELETE RESTRICT
  ON UPDATE CASCADE;
ALTER TABLE "Task"
  ADD CONSTRAINT "Task_workspaceId_leadId_fkey"
  FOREIGN KEY ("workspaceId", "leadId")
  REFERENCES "Lead" ("workspaceId", "id")
  ON DELETE RESTRICT
  ON UPDATE CASCADE;

ALTER TABLE "Note" DROP CONSTRAINT IF EXISTS "Note_contactId_fkey";
ALTER TABLE "Note" DROP CONSTRAINT IF EXISTS "Note_dealId_fkey";
ALTER TABLE "Note" DROP CONSTRAINT IF EXISTS "Note_leadId_fkey";
ALTER TABLE "Note"
  ADD CONSTRAINT "Note_workspaceId_contactId_fkey"
  FOREIGN KEY ("workspaceId", "contactId")
  REFERENCES "Contact" ("workspaceId", "id")
  ON DELETE RESTRICT
  ON UPDATE CASCADE;
ALTER TABLE "Note"
  ADD CONSTRAINT "Note_workspaceId_dealId_fkey"
  FOREIGN KEY ("workspaceId", "dealId")
  REFERENCES "Deal" ("workspaceId", "id")
  ON DELETE RESTRICT
  ON UPDATE CASCADE;
ALTER TABLE "Note"
  ADD CONSTRAINT "Note_workspaceId_leadId_fkey"
  FOREIGN KEY ("workspaceId", "leadId")
  REFERENCES "Lead" ("workspaceId", "id")
  ON DELETE RESTRICT
  ON UPDATE CASCADE;

ALTER TABLE "InternalMessage" DROP CONSTRAINT IF EXISTS "InternalMessage_contactId_fkey";
ALTER TABLE "InternalMessage" DROP CONSTRAINT IF EXISTS "InternalMessage_dealId_fkey";
ALTER TABLE "InternalMessage" DROP CONSTRAINT IF EXISTS "InternalMessage_leadId_fkey";
ALTER TABLE "InternalMessage"
  ADD CONSTRAINT "InternalMessage_workspaceId_contactId_fkey"
  FOREIGN KEY ("workspaceId", "contactId")
  REFERENCES "Contact" ("workspaceId", "id")
  ON DELETE RESTRICT
  ON UPDATE CASCADE;
ALTER TABLE "InternalMessage"
  ADD CONSTRAINT "InternalMessage_workspaceId_dealId_fkey"
  FOREIGN KEY ("workspaceId", "dealId")
  REFERENCES "Deal" ("workspaceId", "id")
  ON DELETE RESTRICT
  ON UPDATE CASCADE;
ALTER TABLE "InternalMessage"
  ADD CONSTRAINT "InternalMessage_workspaceId_leadId_fkey"
  FOREIGN KEY ("workspaceId", "leadId")
  REFERENCES "Lead" ("workspaceId", "id")
  ON DELETE RESTRICT
  ON UPDATE CASCADE;
