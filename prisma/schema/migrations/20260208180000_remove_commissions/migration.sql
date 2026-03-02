-- DropForeignKey (CommissionEarning references UniversityCommission and Application)
-- DropTable CommissionEarning first (references UniversityCommission)
DROP TABLE IF EXISTS "CommissionEarning";

-- DropTable UniversityCommission
DROP TABLE IF EXISTS "UniversityCommission";

-- DropEnum
DROP TYPE IF EXISTS "CommissionStatus";
DROP TYPE IF EXISTS "CommissionType";
