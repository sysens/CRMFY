-- Savatchadagi (deletedAt) kontakt telefon/emailni band qilib turmasligi kerak.
-- 20260311193000 faqat UNIQUE CONSTRAINT'ni qidirgan, bular esa oddiy UNIQUE INDEX bo'lgani uchun qolib ketgan.
-- Faol kontaktlar yagonaligini Contact_workspace_email_active_key / Contact_workspace_phone_active_key ta'minlaydi.
DROP INDEX IF EXISTS "Contact_workspaceId_email_key";
DROP INDEX IF EXISTS "Contact_workspaceId_phone_key";
