-- Universal CRM: workspace darajasidagi sanoat, modullar va lokalizatsiya sozlamalari.
ALTER TABLE "Workspace" ADD COLUMN IF NOT EXISTS "industry" TEXT NOT NULL DEFAULT 'general';
ALTER TABLE "Workspace" ADD COLUMN IF NOT EXISTS "enabledModules" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "Workspace" ADD COLUMN IF NOT EXISTS "defaultCurrency" TEXT NOT NULL DEFAULT 'USD';
ALTER TABLE "Workspace" ADD COLUMN IF NOT EXISTS "timezone" TEXT NOT NULL DEFAULT 'UTC';
ALTER TABLE "Workspace" ADD COLUMN IF NOT EXISTS "locale" TEXT NOT NULL DEFAULT 'uz';
ALTER TABLE "Workspace" ADD COLUMN IF NOT EXISTS "country" TEXT;

-- Backfill: migratsiyagacha yaratilgan barcha workspace'lar ta'lim konsaltingi uchun ishlatilgan.
-- Ularning xatti-harakati o'zgarmasligi uchun education moduli yoqilgan holda qoldiriladi.
-- Ular O'zbekistonda ishlaydi: avval kodda timezone `Asia/Tashkent` deb hardcode qilingan edi,
-- shuning uchun "bugun"/muddat chegaralari o'zgarmasligi uchun shu timezone saqlanadi.
UPDATE "Workspace"
SET "industry" = 'education_consulting',
    "enabledModules" = ARRAY['education', 'tr_residence']::TEXT[],
    "timezone" = 'Asia/Tashkent',
    "country" = COALESCE("country", 'UZ')
WHERE "industry" = 'general'
  AND cardinality("enabledModules") = 0;
