-- Add service type and university preference columns for CRM entities
ALTER TABLE "Contact"
  ADD COLUMN "serviceTypeId" TEXT,
  ADD COLUMN "universityId" TEXT,
  ADD COLUMN "facultyId" TEXT,
  ADD COLUMN "programId" TEXT;

ALTER TABLE "Deal"
  ADD COLUMN "serviceTypeId" TEXT,
  ADD COLUMN "universityId" TEXT,
  ADD COLUMN "facultyId" TEXT,
  ADD COLUMN "programId" TEXT;

ALTER TABLE "Lead"
  ADD COLUMN "serviceTypeId" TEXT,
  ADD COLUMN "universityId" TEXT,
  ADD COLUMN "facultyId" TEXT,
  ADD COLUMN "programId" TEXT;

-- Indexes for scoped filtering
CREATE INDEX "Contact_workspaceId_serviceTypeId_idx" ON "Contact"("workspaceId", "serviceTypeId");
CREATE INDEX "Contact_workspaceId_universityId_idx" ON "Contact"("workspaceId", "universityId");
CREATE INDEX "Contact_workspaceId_facultyId_idx" ON "Contact"("workspaceId", "facultyId");
CREATE INDEX "Contact_workspaceId_programId_idx" ON "Contact"("workspaceId", "programId");

CREATE INDEX "Deal_workspaceId_serviceTypeId_idx" ON "Deal"("workspaceId", "serviceTypeId");
CREATE INDEX "Deal_workspaceId_universityId_idx" ON "Deal"("workspaceId", "universityId");
CREATE INDEX "Deal_workspaceId_facultyId_idx" ON "Deal"("workspaceId", "facultyId");
CREATE INDEX "Deal_workspaceId_programId_idx" ON "Deal"("workspaceId", "programId");

CREATE INDEX "Lead_workspaceId_serviceTypeId_idx" ON "Lead"("workspaceId", "serviceTypeId");
CREATE INDEX "Lead_workspaceId_universityId_idx" ON "Lead"("workspaceId", "universityId");
CREATE INDEX "Lead_workspaceId_facultyId_idx" ON "Lead"("workspaceId", "facultyId");
CREATE INDEX "Lead_workspaceId_programId_idx" ON "Lead"("workspaceId", "programId");

-- Foreign keys (set null on reference deletion to preserve CRM entities)
ALTER TABLE "Contact"
  ADD CONSTRAINT "Contact_serviceTypeId_fkey"
  FOREIGN KEY ("serviceTypeId") REFERENCES "ServiceType"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Contact"
  ADD CONSTRAINT "Contact_universityId_fkey"
  FOREIGN KEY ("universityId") REFERENCES "University"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Contact"
  ADD CONSTRAINT "Contact_facultyId_fkey"
  FOREIGN KEY ("facultyId") REFERENCES "Faculty"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Contact"
  ADD CONSTRAINT "Contact_programId_fkey"
  FOREIGN KEY ("programId") REFERENCES "Program"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Deal"
  ADD CONSTRAINT "Deal_serviceTypeId_fkey"
  FOREIGN KEY ("serviceTypeId") REFERENCES "ServiceType"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Deal"
  ADD CONSTRAINT "Deal_universityId_fkey"
  FOREIGN KEY ("universityId") REFERENCES "University"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Deal"
  ADD CONSTRAINT "Deal_facultyId_fkey"
  FOREIGN KEY ("facultyId") REFERENCES "Faculty"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Deal"
  ADD CONSTRAINT "Deal_programId_fkey"
  FOREIGN KEY ("programId") REFERENCES "Program"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Lead"
  ADD CONSTRAINT "Lead_serviceTypeId_fkey"
  FOREIGN KEY ("serviceTypeId") REFERENCES "ServiceType"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Lead"
  ADD CONSTRAINT "Lead_universityId_fkey"
  FOREIGN KEY ("universityId") REFERENCES "University"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Lead"
  ADD CONSTRAINT "Lead_facultyId_fkey"
  FOREIGN KEY ("facultyId") REFERENCES "Faculty"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Lead"
  ADD CONSTRAINT "Lead_programId_fkey"
  FOREIGN KEY ("programId") REFERENCES "Program"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
