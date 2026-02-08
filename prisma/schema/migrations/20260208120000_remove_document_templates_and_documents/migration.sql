-- DropForeignKey
ALTER TABLE "ApplicationDocument" DROP CONSTRAINT IF EXISTS "ApplicationDocument_applicationId_fkey";
ALTER TABLE "ApplicationDocument" DROP CONSTRAINT IF EXISTS "ApplicationDocument_templateId_fkey";

-- DropTable
DROP TABLE IF EXISTS "ApplicationDocument";

-- DropTable
DROP TABLE IF EXISTS "DocumentTemplate";

-- AlterTable
ALTER TABLE "Application" DROP COLUMN IF EXISTS "documentsStatus";

-- DropEnum
DROP TYPE IF EXISTS "DocStatus";
DROP TYPE IF EXISTS "DocumentCategory";
DROP TYPE IF EXISTS "DocumentsStatus";
