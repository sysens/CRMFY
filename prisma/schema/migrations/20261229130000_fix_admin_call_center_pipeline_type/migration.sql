-- Admin paneldan yaratilgan kompaniyalarda "Call Center voronkasi" xato 'deals' turida saqlangan:
-- Lidlar sahifasi bo'sh chiqadi va oddiy sotuv voronkasi yaratilmaydi.
-- Bitimi bor yoki yonida lid voronkasi bor voronkalarga tegilmaydi.
UPDATE "Pipeline" p
SET "entityType" = 'leads'
WHERE p."entityType" = 'deals'
  AND p."name" = 'Call Center voronkasi'
  AND NOT EXISTS (SELECT 1 FROM "Deal" d WHERE d."pipelineId" = p."id")
  AND NOT EXISTS (
    SELECT 1 FROM "Pipeline" other
    WHERE other."workspaceId" = p."workspaceId" AND other."entityType" = 'leads' AND other."deletedAt" IS NULL
  );
