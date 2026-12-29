-- Vazifalar: kanban ustuni ichidagi tartib (dueAt'ni o'zgartirmasdan saralash uchun).
-- PostgreSQL 11+ da doimiy DEFAULT bilan ustun qo'shish faqat metadata o'zgarishi (jadval qayta yozilmaydi).
ALTER TABLE "Task" ADD COLUMN IF NOT EXISTS "sortOrder" INTEGER NOT NULL DEFAULT 0;

-- Eslatma ishchisi (worker / cron) uchun indeks:
-- WHERE "reminderSent" = false AND "isDone" = false AND "reminderAt" <= now() ORDER BY "reminderAt"
CREATE INDEX IF NOT EXISTS "Task_reminderSent_isDone_reminderAt_idx"
  ON "Task"("reminderSent", "isDone", "reminderAt");

-- Ortiqcha indekslar: ular mos ravishda ("workspaceId", "ownerId", "isDone") va
-- ("workspaceId", "dueAt", "isDone") indekslarining prefiksi bo'lib, yozishni sekinlashtiradi.
DROP INDEX IF EXISTS "Task_workspaceId_ownerId_idx";
DROP INDEX IF EXISTS "Task_workspaceId_dueAt_idx";
