ALTER TABLE "Program"
ALTER COLUMN "durationYears" DROP DEFAULT;

ALTER TABLE "Program"
ALTER COLUMN "durationYears" TYPE DOUBLE PRECISION
USING "durationYears"::double precision;

ALTER TABLE "Program"
ALTER COLUMN "durationYears" SET DEFAULT 4;
