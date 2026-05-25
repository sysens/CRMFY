-- Faza 1: ContactRandevuInfo jadvalini yaratish va Contact'dagi mavjud 9 ta randevu* ustun
-- ma'lumotlarini yangi jadvalga ko'chirish.
-- Contact'dagi eski ustunlar SAQLANADI (backward compat). Faza 3 da o'chiriladi.

-- ===== 1. CREATE TABLE =====

CREATE TABLE "contact_randevu_info" (
  "id"                  TEXT NOT NULL,
  "workspaceId"         TEXT NOT NULL,
  "contactId"           TEXT NOT NULL,
  "registrationNumber"  TEXT,
  "documentNumber"      TEXT,
  "phone"               TEXT,
  "email"               TEXT,
  "lastCheck"           TIMESTAMP(3),
  "status"              TEXT,
  "permitType"          TEXT,
  "dates"               TEXT,
  "pttBarcode"          TEXT,
  "createdAt"           TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"           TIMESTAMP(3) NOT NULL,

  CONSTRAINT "contact_randevu_info_pkey" PRIMARY KEY ("id")
);

-- ===== 2. INDEXES =====

CREATE UNIQUE INDEX "contact_randevu_info_workspaceId_contactId_key"
  ON "contact_randevu_info"("workspaceId", "contactId");

CREATE INDEX "contact_randevu_info_workspaceId_idx"
  ON "contact_randevu_info"("workspaceId");

CREATE INDEX "contact_randevu_info_workspaceId_documentNumber_idx"
  ON "contact_randevu_info"("workspaceId", "documentNumber");

CREATE INDEX "contact_randevu_info_workspaceId_registrationNumber_idx"
  ON "contact_randevu_info"("workspaceId", "registrationNumber");

-- ===== 3. FOREIGN KEYS =====

ALTER TABLE "contact_randevu_info"
  ADD CONSTRAINT "contact_randevu_info_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "contact_randevu_info"
  ADD CONSTRAINT "contact_randevu_info_workspaceId_contactId_fkey"
  FOREIGN KEY ("workspaceId", "contactId") REFERENCES "Contact"("workspaceId", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- ===== 4. COPY EXISTING DATA =====
-- Contact'dagi har bir non-null randevu* ma'lumotini yangi jadvalga ko'chirish

INSERT INTO "contact_randevu_info" (
  "id",
  "workspaceId",
  "contactId",
  "registrationNumber",
  "documentNumber",
  "phone",
  "email",
  "lastCheck",
  "status",
  "permitType",
  "dates",
  "pttBarcode",
  "createdAt",
  "updatedAt"
)
SELECT
  'cri_' || REPLACE(gen_random_uuid()::text, '-', '')  AS "id",
  "workspaceId",
  "id"                          AS "contactId",
  "randevuRegistrationNumber",
  "randevuDocumentNumber",
  "randevuPhone",
  "randevuEmail",
  "randevuLastCheck",
  "randevuStatus",
  "randevuPermitType",
  "randevuDates",
  "randevuPttBarcode",
  NOW()                         AS "createdAt",
  NOW()                         AS "updatedAt"
FROM "Contact"
WHERE "randevuRegistrationNumber" IS NOT NULL
   OR "randevuDocumentNumber"     IS NOT NULL
   OR "randevuPhone"              IS NOT NULL
   OR "randevuEmail"              IS NOT NULL
   OR "randevuLastCheck"          IS NOT NULL
   OR "randevuStatus"             IS NOT NULL
   OR "randevuPermitType"         IS NOT NULL
   OR "randevuDates"              IS NOT NULL
   OR "randevuPttBarcode"         IS NOT NULL;
