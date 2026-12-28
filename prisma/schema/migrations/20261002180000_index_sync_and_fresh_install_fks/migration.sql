-- 1) Sxemada e'lon qilingan, lekin toza o'rnatishda (faqat migratsiyalardan) yaratilmagan indekslar
--    hamda yangi "issiq yo'l" indekslari (inbox ro'yxati, timeline, audit, analytics).
--    IF NOT EXISTS — production'da (ilgari db push bilan yaratilgan bo'lsa) no-op.

-- 2) Birlamchi kalitning dublikati (Workspace.id allaqachon PK).
DROP INDEX IF EXISTS "Workspace_id_idx";

-- 3) Toza o'rnatishda yo'q bo'lgan FK'lar (production'da mavjud bo'lsa o'tkazib yuboriladi).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Pipeline_workspaceId_departmentId_fkey') THEN
    IF current_setting('server_version_num')::int >= 150000 THEN
      EXECUTE 'ALTER TABLE "Pipeline" ADD CONSTRAINT "Pipeline_workspaceId_departmentId_fkey"
        FOREIGN KEY ("workspaceId", "departmentId") REFERENCES "Department"("workspaceId", "id")
        ON DELETE SET NULL ("departmentId") ON UPDATE CASCADE NOT VALID';
    ELSE
      EXECUTE 'ALTER TABLE "Pipeline" ADD CONSTRAINT "Pipeline_workspaceId_departmentId_fkey"
        FOREIGN KEY ("workspaceId", "departmentId") REFERENCES "Department"("workspaceId", "id")
        ON DELETE NO ACTION ON UPDATE CASCADE NOT VALID';
    END IF;
    BEGIN
      ALTER TABLE "Pipeline" VALIDATE CONSTRAINT "Pipeline_workspaceId_departmentId_fkey";
    EXCEPTION WHEN others THEN
      RAISE NOTICE 'Pipeline_workspaceId_departmentId_fkey left NOT VALID: %', SQLERRM;
    END;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'VisaEvent_workspaceId_fkey') THEN
    ALTER TABLE "VisaEvent" ADD CONSTRAINT "VisaEvent_workspaceId_fkey"
      FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
      ON DELETE CASCADE ON UPDATE CASCADE NOT VALID;
    BEGIN
      ALTER TABLE "VisaEvent" VALIDATE CONSTRAINT "VisaEvent_workspaceId_fkey";
    EXCEPTION WHEN others THEN
      RAISE NOTICE 'VisaEvent_workspaceId_fkey left NOT VALID: %', SQLERRM;
    END;
  END IF;
END $$;
