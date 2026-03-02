-- AlterEnum
ALTER TYPE "ProgramDegree" ADD VALUE 'LANGUAGE_COURSE';

-- CreateIndex
CREATE INDEX "Application_dealId_idx" ON "Application"("dealId");

-- AddForeignKey
ALTER TABLE "Application" ADD CONSTRAINT "Application_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "Deal"("id") ON DELETE SET NULL ON UPDATE CASCADE;
