-- User.telegramChatId: foydalanuvchining shaxsiy Telegram bot chat ID'si.
-- Robot notification'larini Telegram orqali yuborish uchun ishlatamiz.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "telegramChatId" TEXT;

CREATE INDEX IF NOT EXISTS "User_telegramChatId_idx" ON "User"("telegramChatId");
