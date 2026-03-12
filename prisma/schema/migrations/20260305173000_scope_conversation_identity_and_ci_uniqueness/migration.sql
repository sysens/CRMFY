-- Normalize whitespace before uniqueness reconciliation
UPDATE "University"
SET "name" = BTRIM("name")
WHERE "name" <> BTRIM("name");

UPDATE "Faculty"
SET "name" = BTRIM("name")
WHERE "name" <> BTRIM("name");

UPDATE "Program"
SET "name" = BTRIM("name")
WHERE "name" <> BTRIM("name");

-- Re-scope conversation identity to channel account level
DROP INDEX IF EXISTS "Conversation_workspaceId_externalChatId_key";
CREATE UNIQUE INDEX IF NOT EXISTS "Conversation_workspaceId_channelAccountId_externalChatId_key"
ON "Conversation"("workspaceId", "channelAccountId", "externalChatId");

-- Temporarily drop exact-match uniqueness to allow safe remapping before dedupe
DROP INDEX IF EXISTS "Faculty_universityId_name_key";
DROP INDEX IF EXISTS "Program_universityId_name_degree_key";

-- Deduplicate University rows (case/trim insensitive by workspace), remap dependent records
WITH ranked_universities AS (
  SELECT
    "id",
    "workspaceId",
    LOWER(BTRIM("name")) AS normalized_name,
    FIRST_VALUE("id") OVER (
      PARTITION BY "workspaceId", LOWER(BTRIM("name"))
      ORDER BY "createdAt" ASC, "id" ASC
    ) AS keeper_id,
    ROW_NUMBER() OVER (
      PARTITION BY "workspaceId", LOWER(BTRIM("name"))
      ORDER BY "createdAt" ASC, "id" ASC
    ) AS rn
  FROM "University"
),
duplicate_universities AS (
  SELECT "id", keeper_id
  FROM ranked_universities
  WHERE rn > 1
)
UPDATE "Faculty" f
SET "universityId" = d.keeper_id
FROM duplicate_universities d
WHERE f."universityId" = d."id";

WITH ranked_universities AS (
  SELECT
    "id",
    "workspaceId",
    LOWER(BTRIM("name")) AS normalized_name,
    FIRST_VALUE("id") OVER (
      PARTITION BY "workspaceId", LOWER(BTRIM("name"))
      ORDER BY "createdAt" ASC, "id" ASC
    ) AS keeper_id,
    ROW_NUMBER() OVER (
      PARTITION BY "workspaceId", LOWER(BTRIM("name"))
      ORDER BY "createdAt" ASC, "id" ASC
    ) AS rn
  FROM "University"
),
duplicate_universities AS (
  SELECT "id", keeper_id
  FROM ranked_universities
  WHERE rn > 1
)
UPDATE "Program" p
SET "universityId" = d.keeper_id
FROM duplicate_universities d
WHERE p."universityId" = d."id";

WITH ranked_universities AS (
  SELECT
    "id",
    "workspaceId",
    LOWER(BTRIM("name")) AS normalized_name,
    FIRST_VALUE("id") OVER (
      PARTITION BY "workspaceId", LOWER(BTRIM("name"))
      ORDER BY "createdAt" ASC, "id" ASC
    ) AS keeper_id,
    ROW_NUMBER() OVER (
      PARTITION BY "workspaceId", LOWER(BTRIM("name"))
      ORDER BY "createdAt" ASC, "id" ASC
    ) AS rn
  FROM "University"
),
duplicate_universities AS (
  SELECT "id", keeper_id
  FROM ranked_universities
  WHERE rn > 1
)
UPDATE "Application" a
SET "universityId" = d.keeper_id
FROM duplicate_universities d
WHERE a."universityId" = d."id";

WITH ranked_universities AS (
  SELECT
    "id",
    "workspaceId",
    LOWER(BTRIM("name")) AS normalized_name,
    FIRST_VALUE("id") OVER (
      PARTITION BY "workspaceId", LOWER(BTRIM("name"))
      ORDER BY "createdAt" ASC, "id" ASC
    ) AS keeper_id,
    ROW_NUMBER() OVER (
      PARTITION BY "workspaceId", LOWER(BTRIM("name"))
      ORDER BY "createdAt" ASC, "id" ASC
    ) AS rn
  FROM "University"
),
duplicate_universities AS (
  SELECT "id", keeper_id
  FROM ranked_universities
  WHERE rn > 1
)
UPDATE "CustomFieldValue" c
SET "entityId" = d.keeper_id
FROM duplicate_universities d
WHERE c."entityType"::text = 'university'
  AND c."entityId" = d."id";

WITH ranked_universities AS (
  SELECT
    "id",
    "workspaceId",
    LOWER(BTRIM("name")) AS normalized_name,
    ROW_NUMBER() OVER (
      PARTITION BY "workspaceId", LOWER(BTRIM("name"))
      ORDER BY "createdAt" ASC, "id" ASC
    ) AS rn
  FROM "University"
)
DELETE FROM "University" u
USING ranked_universities r
WHERE u."id" = r."id"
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

-- Case-insensitive uniqueness guarantees (DB-level)
CREATE UNIQUE INDEX IF NOT EXISTS "Faculty_universityId_name_key"
ON "Faculty"("universityId", "name");

CREATE UNIQUE INDEX IF NOT EXISTS "Program_universityId_name_degree_key"
ON "Program"("universityId", "name", "degree");

CREATE UNIQUE INDEX IF NOT EXISTS "University_workspaceId_name_ci_key"
ON "University"("workspaceId", LOWER(BTRIM("name")));

CREATE UNIQUE INDEX IF NOT EXISTS "Faculty_universityId_name_ci_key"
ON "Faculty"("universityId", LOWER(BTRIM("name")));

CREATE UNIQUE INDEX IF NOT EXISTS "Program_universityId_degree_name_ci_key"
ON "Program"("universityId", "degree", LOWER(BTRIM("name")));
