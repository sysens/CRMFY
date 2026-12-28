-- Fresh-install repair: ba'zi ustunlar production'ga qo'lda / `db push` orqali qo'shilgan va
-- hech qaysi migratsiyada yaratilmagan. Toza bazada keyingi migratsiyalar ularga murojaat
-- qilgani uchun `prisma migrate deploy` yiqilardi. Hammasi IF NOT EXISTS — production'da no-op.
ALTER TABLE "Pipeline" ADD COLUMN IF NOT EXISTS "departmentId" TEXT;
