ALTER TABLE "Contact"
  ADD COLUMN IF NOT EXISTS "serviceTypeId" TEXT,
  ADD COLUMN IF NOT EXISTS "universityId" TEXT,
  ADD COLUMN IF NOT EXISTS "facultyId" TEXT,
  ADD COLUMN IF NOT EXISTS "programId" TEXT;

ALTER TABLE "Deal"
  ADD COLUMN IF NOT EXISTS "serviceTypeId" TEXT,
  ADD COLUMN IF NOT EXISTS "universityId" TEXT,
  ADD COLUMN IF NOT EXISTS "facultyId" TEXT,
  ADD COLUMN IF NOT EXISTS "programId" TEXT;

ALTER TABLE "Lead"
  ADD COLUMN IF NOT EXISTS "serviceTypeId" TEXT,
  ADD COLUMN IF NOT EXISTS "universityId" TEXT,
  ADD COLUMN IF NOT EXISTS "facultyId" TEXT,
  ADD COLUMN IF NOT EXISTS "programId" TEXT;

CREATE INDEX IF NOT EXISTS "Contact_workspaceId_serviceTypeId_idx"
  ON "Contact"("workspaceId", "serviceTypeId");

CREATE INDEX IF NOT EXISTS "Contact_workspaceId_universityId_idx"
  ON "Contact"("workspaceId", "universityId");

CREATE INDEX IF NOT EXISTS "Contact_workspaceId_facultyId_idx"
  ON "Contact"("workspaceId", "facultyId");

CREATE INDEX IF NOT EXISTS "Contact_workspaceId_programId_idx"
  ON "Contact"("workspaceId", "programId");

CREATE INDEX IF NOT EXISTS "Deal_workspaceId_serviceTypeId_idx"
  ON "Deal"("workspaceId", "serviceTypeId");

CREATE INDEX IF NOT EXISTS "Deal_workspaceId_universityId_idx"
  ON "Deal"("workspaceId", "universityId");

CREATE INDEX IF NOT EXISTS "Deal_workspaceId_facultyId_idx"
  ON "Deal"("workspaceId", "facultyId");

CREATE INDEX IF NOT EXISTS "Deal_workspaceId_programId_idx"
  ON "Deal"("workspaceId", "programId");

CREATE INDEX IF NOT EXISTS "Lead_workspaceId_serviceTypeId_idx"
  ON "Lead"("workspaceId", "serviceTypeId");

CREATE INDEX IF NOT EXISTS "Lead_workspaceId_universityId_idx"
  ON "Lead"("workspaceId", "universityId");

CREATE INDEX IF NOT EXISTS "Lead_workspaceId_facultyId_idx"
  ON "Lead"("workspaceId", "facultyId");

CREATE INDEX IF NOT EXISTS "Lead_workspaceId_programId_idx"
  ON "Lead"("workspaceId", "programId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Contact_serviceTypeId_fkey'
  ) THEN
    ALTER TABLE "Contact"
      ADD CONSTRAINT "Contact_serviceTypeId_fkey"
      FOREIGN KEY ("serviceTypeId") REFERENCES "ServiceType"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Contact_universityId_fkey'
  ) THEN
    ALTER TABLE "Contact"
      ADD CONSTRAINT "Contact_universityId_fkey"
      FOREIGN KEY ("universityId") REFERENCES "University"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Contact_facultyId_fkey'
  ) THEN
    ALTER TABLE "Contact"
      ADD CONSTRAINT "Contact_facultyId_fkey"
      FOREIGN KEY ("facultyId") REFERENCES "Faculty"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Contact_programId_fkey'
  ) THEN
    ALTER TABLE "Contact"
      ADD CONSTRAINT "Contact_programId_fkey"
      FOREIGN KEY ("programId") REFERENCES "Program"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Deal_serviceTypeId_fkey'
  ) THEN
    ALTER TABLE "Deal"
      ADD CONSTRAINT "Deal_serviceTypeId_fkey"
      FOREIGN KEY ("serviceTypeId") REFERENCES "ServiceType"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Deal_universityId_fkey'
  ) THEN
    ALTER TABLE "Deal"
      ADD CONSTRAINT "Deal_universityId_fkey"
      FOREIGN KEY ("universityId") REFERENCES "University"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Deal_facultyId_fkey'
  ) THEN
    ALTER TABLE "Deal"
      ADD CONSTRAINT "Deal_facultyId_fkey"
      FOREIGN KEY ("facultyId") REFERENCES "Faculty"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Deal_programId_fkey'
  ) THEN
    ALTER TABLE "Deal"
      ADD CONSTRAINT "Deal_programId_fkey"
      FOREIGN KEY ("programId") REFERENCES "Program"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Lead_serviceTypeId_fkey'
  ) THEN
    ALTER TABLE "Lead"
      ADD CONSTRAINT "Lead_serviceTypeId_fkey"
      FOREIGN KEY ("serviceTypeId") REFERENCES "ServiceType"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Lead_universityId_fkey'
  ) THEN
    ALTER TABLE "Lead"
      ADD CONSTRAINT "Lead_universityId_fkey"
      FOREIGN KEY ("universityId") REFERENCES "University"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Lead_facultyId_fkey'
  ) THEN
    ALTER TABLE "Lead"
      ADD CONSTRAINT "Lead_facultyId_fkey"
      FOREIGN KEY ("facultyId") REFERENCES "Faculty"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Lead_programId_fkey'
  ) THEN
    ALTER TABLE "Lead"
      ADD CONSTRAINT "Lead_programId_fkey"
      FOREIGN KEY ("programId") REFERENCES "Program"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
