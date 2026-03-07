CREATE TABLE "ProgramDegreeOption" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProgramDegreeOption_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "ProgramDegreeOption"
ADD CONSTRAINT "ProgramDegreeOption_workspaceId_fkey"
FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

CREATE UNIQUE INDEX "ProgramDegreeOption_workspaceId_name_key"
ON "ProgramDegreeOption"("workspaceId", "name");

CREATE INDEX "ProgramDegreeOption_workspaceId_order_idx"
ON "ProgramDegreeOption"("workspaceId", "order");

ALTER TABLE "Program"
ALTER COLUMN "degree" TYPE TEXT
USING CASE "degree"::text
  WHEN 'BACHELOR' THEN 'Bakalavr'
  WHEN 'MASTER' THEN 'Magistr'
  WHEN 'PHD' THEN 'Doktorantura'
  WHEN 'ASSOCIATE' THEN 'Associate'
  WHEN 'CERTIFICATE' THEN 'Sertifikat'
  WHEN 'LANGUAGE_COURSE' THEN 'Til kursi'
  ELSE "degree"::text
END;

DROP TYPE IF EXISTS "ProgramDegree";

INSERT INTO "ProgramDegreeOption" ("id", "workspaceId", "name", "order")
SELECT
  'deg_' || substr(md5(w."id" || defaults."name" || defaults."sortOrder"::text), 1, 24),
  w."id",
  defaults."name",
  defaults."sortOrder"
FROM "Workspace" w
CROSS JOIN (
  VALUES
    ('Bakalavr', 1),
    ('Magistr', 2),
    ('Doktorantura', 3),
    ('Associate', 4),
    ('Sertifikat', 5),
    ('Til kursi', 6)
) AS defaults("name", "sortOrder")
ON CONFLICT ("workspaceId", "name") DO NOTHING;

INSERT INTO "ProgramDegreeOption" ("id", "workspaceId", "name", "order")
SELECT
  'deg_' || substr(md5(source."workspaceId" || source."name"), 1, 24),
  source."workspaceId",
  source."name",
  source."sortOrder"
FROM (
  SELECT DISTINCT
    university."workspaceId" AS "workspaceId",
    program."degree" AS "name",
    100 AS "sortOrder"
  FROM "Program" program
  INNER JOIN "University" university
    ON university."id" = program."universityId"
  WHERE btrim(program."degree") <> ''
) AS source
ON CONFLICT ("workspaceId", "name") DO NOTHING;
