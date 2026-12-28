-- Webform webhook kirish nuqtasi: default o'chiq, per-form secret, xavfsiz redirect.
ALTER TABLE "Webform" ADD COLUMN IF NOT EXISTS "webhookEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Webform" ADD COLUMN IF NOT EXISTS "webhookSecret" TEXT;
ALTER TABLE "Webform" ADD COLUMN IF NOT EXISTS "successRedirectUrl" TEXT;

-- Backfill: webhook orqali allaqachon lid qabul qilgan formalar ishlashda davom etadi
-- (legacy rejim: secret yo'q). Admin UI'da secret yaratishi bilan imzo majburiy bo'ladi.
UPDATE "Webform" w
SET "webhookEnabled" = true
WHERE EXISTS (
  SELECT 1
  FROM "TimelineEvent" t
  WHERE t."workspaceId" = w."workspaceId"
    AND t."type" = 'webform_webhook_submission'
    AND t."payloadJson"->>'webformId' = w."id"
);

-- Workflow tasdiqlash/forma: kim qaror qilganini qayd etish.
ALTER TABLE "WorkflowApproval" ADD COLUMN IF NOT EXISTS "decidedByUserId" TEXT;
ALTER TABLE "WorkflowFormRequest" ADD COLUMN IF NOT EXISTS "submittedByUserId" TEXT;

-- Workspace darajasidagi opt-in avtomatlashtirish sozlamalari.
CREATE TABLE IF NOT EXISTS "WorkspaceAutomationSettings" (
    "workspaceId" TEXT NOT NULL,
    "leadSlaEnabled" BOOLEAN,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "WorkspaceAutomationSettings_pkey" PRIMARY KEY ("workspaceId")
);
