-- CRM yaxlitligi:
--   1) Pipeline."entityType" — voronka maqsadi endi nom bo'yicha taxmin qilinmaydi.
--   2) Deal → Pipeline/Stage FK: CASCADE → NO ACTION (trash purge tirik bitimlarni o'chirmasin).
--   3) HTML-encode qilib saqlangan matnlarni (sanitizeText) asl holiga qaytarish.
-- Barcha qadamlar idempotent.

-- ---------------------------------------------------------------------------
-- 1) Pipeline.entityType ("deals" | "leads" | "applications")
-- ---------------------------------------------------------------------------
ALTER TABLE "Pipeline" ADD COLUMN IF NOT EXISTS "entityType" TEXT NOT NULL DEFAULT 'deals';

-- Backfill: avvalgi nom/bo'lim/org unit kalit so'zlari evristikasidan (app/api/pipelines/route.ts).
-- Faqat hali default ('deals') bo'lgan qatorlar ko'rib chiqiladi.
WITH scope AS (
  SELECT
    p."id",
    lower(concat_ws(' ', p."name", d."name", o."name")) AS s,
    EXISTS (
      SELECT 1 FROM "Stage" st
      WHERE st."pipelineId" = p."id" AND left(st."id", 15) = '__lead_stage__:'
    ) AS has_lead_stage_rows,
    EXISTS (
      SELECT 1 FROM "Deal" dl
      WHERE dl."pipelineId" = p."id" AND dl."deletedAt" IS NULL
    ) AS has_active_deals
  FROM "Pipeline" p
  LEFT JOIN "Department" d ON d."id" = p."departmentId"
  LEFT JOIN "OrgUnit" o ON o."id" = p."orgUnitId"
  WHERE p."entityType" = 'deals'
),
classified AS (
  SELECT
    "id",
    CASE
      WHEN has_lead_stage_rows THEN 'leads'
      WHEN s ~ '(hujjat|document)' AND s !~ '(sotuv|sales|bitim|deal)' THEN 'applications'
      WHEN s ~ 'call ?center' AND s !~ '(sotuv|sales|bitim|deal)' THEN 'leads'
      WHEN s ~ '(lid|lead)' AND s !~ '(sotuv|sales|bitim|deal)' AND NOT has_active_deals THEN 'leads'
      ELSE 'deals'
    END AS entity_type
  FROM scope
)
UPDATE "Pipeline" p
SET "entityType" = c.entity_type
FROM classified c
WHERE p."id" = c."id"
  AND c.entity_type <> 'deals';

CREATE INDEX IF NOT EXISTS "Pipeline_workspaceId_entityType_idx" ON "Pipeline"("workspaceId", "entityType");

-- ---------------------------------------------------------------------------
-- 2) Deal → Pipeline / Stage: ON DELETE NO ACTION
--    (Workspace o'chirilganda Pipeline va Deal bitta statement'da kaskad bo'ladi —
--     NO ACTION statement oxirida tekshiriladi, shuning uchun bu ishlayveradi.)
-- ---------------------------------------------------------------------------
ALTER TABLE "Deal" DROP CONSTRAINT IF EXISTS "Deal_workspaceId_pipelineId_fkey";
ALTER TABLE "Deal"
  ADD CONSTRAINT "Deal_workspaceId_pipelineId_fkey"
  FOREIGN KEY ("workspaceId", "pipelineId") REFERENCES "Pipeline"("workspaceId", "id")
  ON DELETE NO ACTION ON UPDATE CASCADE NOT VALID;
ALTER TABLE "Deal" VALIDATE CONSTRAINT "Deal_workspaceId_pipelineId_fkey";

ALTER TABLE "Deal" DROP CONSTRAINT IF EXISTS "Deal_workspaceId_stageId_fkey";
ALTER TABLE "Deal"
  ADD CONSTRAINT "Deal_workspaceId_stageId_fkey"
  FOREIGN KEY ("workspaceId", "stageId") REFERENCES "Stage"("workspaceId", "id")
  ON DELETE NO ACTION ON UPDATE CASCADE NOT VALID;
ALTER TABLE "Deal" VALIDATE CONSTRAINT "Deal_workspaceId_stageId_fkey";

-- ---------------------------------------------------------------------------
-- 3) HTML entity decode (sanitizeText lid nomlari/sarlavhalari va kontakt nomlarini
--    &#x27; &#x2F; &quot; &lt; &gt; ko'rinishida saqlagan; React o'zi escape qiladi).
--    &amp; eng oxirida decode qilinadi. Faqat entity bor qatorlar yangilanadi.
-- ---------------------------------------------------------------------------
UPDATE "Contact"
SET "name" = replace(replace(replace(replace(replace(replace("name",
  '&#x27;', ''''), '&#x2F;', '/'), '&quot;', '"'), '&lt;', '<'), '&gt;', '>'), '&amp;', '&')
WHERE "name" LIKE '%&%;%' AND "name" ~ '&(#x27|#x2F|quot|lt|gt|amp);';

UPDATE "Lead"
SET "title" = replace(replace(replace(replace(replace(replace("title",
  '&#x27;', ''''), '&#x2F;', '/'), '&quot;', '"'), '&lt;', '<'), '&gt;', '>'), '&amp;', '&')
WHERE "title" LIKE '%&%;%' AND "title" ~ '&(#x27|#x2F|quot|lt|gt|amp);';

UPDATE "Lead"
SET "name" = replace(replace(replace(replace(replace(replace("name",
  '&#x27;', ''''), '&#x2F;', '/'), '&quot;', '"'), '&lt;', '<'), '&gt;', '>'), '&amp;', '&')
WHERE "name" LIKE '%&%;%' AND "name" ~ '&(#x27|#x2F|quot|lt|gt|amp);';

UPDATE "Lead"
SET "firstName" = replace(replace(replace(replace(replace(replace("firstName",
  '&#x27;', ''''), '&#x2F;', '/'), '&quot;', '"'), '&lt;', '<'), '&gt;', '>'), '&amp;', '&')
WHERE "firstName" LIKE '%&%;%' AND "firstName" ~ '&(#x27|#x2F|quot|lt|gt|amp);';

UPDATE "Lead"
SET "lastName" = replace(replace(replace(replace(replace(replace("lastName",
  '&#x27;', ''''), '&#x2F;', '/'), '&quot;', '"'), '&lt;', '<'), '&gt;', '>'), '&amp;', '&')
WHERE "lastName" LIKE '%&%;%' AND "lastName" ~ '&(#x27|#x2F|quot|lt|gt|amp);';

-- Lead → deal konvertatsiyasi lead.title'ni Deal.title'ga ko'chirgan.
UPDATE "Deal"
SET "title" = replace(replace(replace(replace(replace(replace("title",
  '&#x27;', ''''), '&#x2F;', '/'), '&quot;', '"'), '&lt;', '<'), '&gt;', '>'), '&amp;', '&')
WHERE "title" LIKE '%&%;%' AND "title" ~ '&(#x27|#x2F|quot|lt|gt|amp);';
