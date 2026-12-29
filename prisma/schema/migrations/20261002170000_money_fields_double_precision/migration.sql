-- Pul summalari "cents" (minor unit) da 32-bit INTEGER sifatida saqlanardi: maksimum
-- 2 147 483 647 → 21 474 836.47 birlik. UZS kabi valyutalarda (~$1.7k) bitim yaratish/yangilash
-- "value out of range" bilan yiqilardi. DOUBLE PRECISION 2^53 gacha butun sonlarni aniq saqlaydi
-- (≈ 90 trillion birlik), Prisma'da tip `number` bo'lib qoladi — ilova kodi o'zgarmaydi.
-- Qiymatlar baribir butun "cents" — ilova Math.round / z.int() bilan yozadi.
ALTER TABLE "Deal" ALTER COLUMN "valueCents" TYPE DOUBLE PRECISION USING "valueCents"::DOUBLE PRECISION;
ALTER TABLE "SalesTarget" ALTER COLUMN "targetCents" TYPE DOUBLE PRECISION USING "targetCents"::DOUBLE PRECISION;
ALTER TABLE "MarketingSpend" ALTER COLUMN "amountCents" TYPE DOUBLE PRECISION USING "amountCents"::DOUBLE PRECISION;
ALTER TABLE "CrmPaymentLink" ALTER COLUMN "amountCents" TYPE DOUBLE PRECISION USING "amountCents"::DOUBLE PRECISION;
ALTER TABLE "CrmPayment" ALTER COLUMN "amountCents" TYPE DOUBLE PRECISION USING "amountCents"::DOUBLE PRECISION;
ALTER TABLE "CrmPaymentResource" ALTER COLUMN "amountCents" TYPE DOUBLE PRECISION USING "amountCents"::DOUBLE PRECISION;
