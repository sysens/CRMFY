-- Universitet yoki dastur katalogdan o'chirilganda unga bog'langan arizalar (va to'lov/viza
-- yozuvlari) CASCADE bilan o'chib ketardi. NO ACTION — bevosita o'chirishni bloklaydi,
-- lekin workspace o'chirilganda (bir statement ichidagi cascade) xalaqit bermaydi.
ALTER TABLE "Application" DROP CONSTRAINT IF EXISTS "Application_workspaceId_universityId_fkey";
ALTER TABLE "Application"
  ADD CONSTRAINT "Application_workspaceId_universityId_fkey"
  FOREIGN KEY ("workspaceId", "universityId") REFERENCES "University"("workspaceId", "id")
  ON DELETE NO ACTION ON UPDATE CASCADE NOT VALID;
ALTER TABLE "Application" VALIDATE CONSTRAINT "Application_workspaceId_universityId_fkey";

ALTER TABLE "Application" DROP CONSTRAINT IF EXISTS "Application_workspaceId_programId_fkey";
ALTER TABLE "Application"
  ADD CONSTRAINT "Application_workspaceId_programId_fkey"
  FOREIGN KEY ("workspaceId", "programId") REFERENCES "Program"("workspaceId", "id")
  ON DELETE NO ACTION ON UPDATE CASCADE NOT VALID;
ALTER TABLE "Application" VALIDATE CONSTRAINT "Application_workspaceId_programId_fkey";
