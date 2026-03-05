-- Normalize whitespace before uniqueness constraints
UPDATE "Faculty"
SET "name" = BTRIM("name")
WHERE "name" <> BTRIM("name");

UPDATE "Program"
SET "name" = BTRIM("name")
WHERE "name" <> BTRIM("name");

-- Deduplicate CustomFieldValue rows before creating unique constraint
WITH ranked_custom_field_values AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (
      PARTITION BY "workspaceId", "entityType", "entityId", "fieldId"
      ORDER BY "createdAt" DESC, "id" DESC
    ) AS rn
  FROM "CustomFieldValue"
)
DELETE FROM "CustomFieldValue" c
USING ranked_custom_field_values r
WHERE c."id" = r."id"
  AND r.rn > 1;

-- Deduplicate Faculty rows (case/trim insensitive), remap programs to kept faculty
WITH ranked_faculties AS (
  SELECT
    "id",
    "universityId",
    LOWER(BTRIM("name")) AS normalized_name,
    FIRST_VALUE("id") OVER (
      PARTITION BY "universityId", LOWER(BTRIM("name"))
      ORDER BY "createdAt" ASC, "id" ASC
    ) AS keeper_id,
    ROW_NUMBER() OVER (
      PARTITION BY "universityId", LOWER(BTRIM("name"))
      ORDER BY "createdAt" ASC, "id" ASC
    ) AS rn
  FROM "Faculty"
),
duplicate_faculties AS (
  SELECT "id", keeper_id
  FROM ranked_faculties
  WHERE rn > 1
)
UPDATE "Program" p
SET "facultyId" = d.keeper_id
FROM duplicate_faculties d
WHERE p."facultyId" = d."id";

WITH ranked_faculties AS (
  SELECT
    "id",
    "universityId",
    LOWER(BTRIM("name")) AS normalized_name,
    ROW_NUMBER() OVER (
      PARTITION BY "universityId", LOWER(BTRIM("name"))
      ORDER BY "createdAt" ASC, "id" ASC
    ) AS rn
  FROM "Faculty"
)
DELETE FROM "Faculty" f
USING ranked_faculties r
WHERE f."id" = r."id"
  AND r.rn > 1;

-- Deduplicate Program rows (case/trim insensitive by university+degree+name), remap applications
WITH ranked_programs AS (
  SELECT
    "id",
    "universityId",
    "degree",
    LOWER(BTRIM("name")) AS normalized_name,
    FIRST_VALUE("id") OVER (
      PARTITION BY "universityId", "degree", LOWER(BTRIM("name"))
      ORDER BY "createdAt" ASC, "id" ASC
    ) AS keeper_id,
    ROW_NUMBER() OVER (
      PARTITION BY "universityId", "degree", LOWER(BTRIM("name"))
      ORDER BY "createdAt" ASC, "id" ASC
    ) AS rn
  FROM "Program"
),
duplicate_programs AS (
  SELECT "id", keeper_id
  FROM ranked_programs
  WHERE rn > 1
)
UPDATE "Application" a
SET "programId" = d.keeper_id
FROM duplicate_programs d
WHERE a."programId" = d."id";

WITH ranked_programs AS (
  SELECT
    "id",
    "universityId",
    "degree",
    LOWER(BTRIM("name")) AS normalized_name,
    ROW_NUMBER() OVER (
      PARTITION BY "universityId", "degree", LOWER(BTRIM("name"))
      ORDER BY "createdAt" ASC, "id" ASC
    ) AS rn
  FROM "Program"
)
DELETE FROM "Program" p
USING ranked_programs r
WHERE p."id" = r."id"
  AND r.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS "CustomFieldValue_workspaceId_entityType_entityId_fieldId_key"
ON "CustomFieldValue"("workspaceId", "entityType", "entityId", "fieldId");

CREATE UNIQUE INDEX IF NOT EXISTS "Faculty_universityId_name_key"
ON "Faculty"("universityId", "name");

CREATE UNIQUE INDEX IF NOT EXISTS "Program_universityId_name_degree_key"
ON "Program"("universityId", "name", "degree");
