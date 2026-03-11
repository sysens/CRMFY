CREATE UNIQUE INDEX IF NOT EXISTS "ChannelAccount_workspaceId_id_key"
ON "ChannelAccount"("workspaceId", "id");

CREATE UNIQUE INDEX IF NOT EXISTS "CustomRole_workspaceId_id_key"
ON "CustomRole"("workspaceId", "id");

CREATE UNIQUE INDEX IF NOT EXISTS "TelegramSession_workspaceId_channelAccountId_key"
ON "TelegramSession"("workspaceId", "channelAccountId");

CREATE UNIQUE INDEX IF NOT EXISTS "WhatsAppSession_workspaceId_channelAccountId_key"
ON "WhatsAppSession"("workspaceId", "channelAccountId");

UPDATE "Contact" AS c
SET "leadSourceId" = NULL
FROM "LeadSource" AS ls
WHERE c."leadSourceId" = ls."id"
  AND c."workspaceId" <> ls."workspaceId";

UPDATE "WorkspaceMember" AS wm
SET "customRoleId" = NULL
FROM "CustomRole" AS cr
WHERE wm."customRoleId" = cr."id"
  AND wm."workspaceId" <> cr."workspaceId";

DELETE FROM "Permission" AS p
USING "CustomRole" AS cr
WHERE p."roleId" = cr."id"
  AND p."workspaceId" <> cr."workspaceId";

DELETE FROM "CustomFieldDefinition" AS cfd
USING "ServiceType" AS st
WHERE cfd."serviceTypeId" = st."id"
  AND cfd."workspaceId" <> st."workspaceId";

DELETE FROM "Conversation" AS c
USING "ChannelAccount" AS ca
WHERE c."channelAccountId" = ca."id"
  AND c."workspaceId" <> ca."workspaceId";

DELETE FROM "TelegramSession" AS ts
USING "ChannelAccount" AS ca
WHERE ts."channelAccountId" = ca."id"
  AND ts."workspaceId" <> ca."workspaceId";

DELETE FROM "WhatsAppSession" AS ws
USING "ChannelAccount" AS ca
WHERE ws."channelAccountId" = ca."id"
  AND ws."workspaceId" <> ca."workspaceId";

DELETE FROM "Webform" AS w
USING "Pipeline" AS p
WHERE w."pipelineId" = p."id"
  AND w."workspaceId" <> p."workspaceId";

DELETE FROM "Webform" AS w
USING "Stage" AS s
WHERE w."stageId" = s."id"
  AND w."workspaceId" <> s."workspaceId";

ALTER TABLE "Contact"
DROP CONSTRAINT IF EXISTS "Contact_leadSourceId_fkey";

ALTER TABLE "Contact"
ADD CONSTRAINT "Contact_workspaceId_leadSourceId_fkey"
FOREIGN KEY ("workspaceId", "leadSourceId")
REFERENCES "LeadSource"("workspaceId", "id")
ON DELETE RESTRICT
ON UPDATE CASCADE;

ALTER TABLE "Conversation"
DROP CONSTRAINT IF EXISTS "Conversation_channelAccountId_fkey";

ALTER TABLE "Conversation"
ADD CONSTRAINT "Conversation_workspaceId_channelAccountId_fkey"
FOREIGN KEY ("workspaceId", "channelAccountId")
REFERENCES "ChannelAccount"("workspaceId", "id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "TelegramSession"
DROP CONSTRAINT IF EXISTS "TelegramSession_channelAccountId_fkey";

ALTER TABLE "TelegramSession"
ADD CONSTRAINT "TelegramSession_workspaceId_channelAccountId_fkey"
FOREIGN KEY ("workspaceId", "channelAccountId")
REFERENCES "ChannelAccount"("workspaceId", "id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "WhatsAppSession"
DROP CONSTRAINT IF EXISTS "WhatsAppSession_channelAccountId_fkey";

ALTER TABLE "WhatsAppSession"
ADD CONSTRAINT "WhatsAppSession_workspaceId_channelAccountId_fkey"
FOREIGN KEY ("workspaceId", "channelAccountId")
REFERENCES "ChannelAccount"("workspaceId", "id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "Webform"
DROP CONSTRAINT IF EXISTS "Webform_pipelineId_fkey";

ALTER TABLE "Webform"
ADD CONSTRAINT "Webform_workspaceId_pipelineId_fkey"
FOREIGN KEY ("workspaceId", "pipelineId")
REFERENCES "Pipeline"("workspaceId", "id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "Webform"
DROP CONSTRAINT IF EXISTS "Webform_stageId_fkey";

ALTER TABLE "Webform"
ADD CONSTRAINT "Webform_workspaceId_stageId_fkey"
FOREIGN KEY ("workspaceId", "stageId")
REFERENCES "Stage"("workspaceId", "id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "CustomFieldDefinition"
DROP CONSTRAINT IF EXISTS "CustomFieldDefinition_serviceTypeId_fkey";

ALTER TABLE "CustomFieldDefinition"
ADD CONSTRAINT "CustomFieldDefinition_workspaceId_serviceTypeId_fkey"
FOREIGN KEY ("workspaceId", "serviceTypeId")
REFERENCES "ServiceType"("workspaceId", "id")
ON DELETE RESTRICT
ON UPDATE CASCADE;

ALTER TABLE "Permission"
DROP CONSTRAINT IF EXISTS "Permission_roleId_fkey";

ALTER TABLE "Permission"
ADD CONSTRAINT "Permission_workspaceId_roleId_fkey"
FOREIGN KEY ("workspaceId", "roleId")
REFERENCES "CustomRole"("workspaceId", "id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "WorkspaceMember"
DROP CONSTRAINT IF EXISTS "WorkspaceMember_customRoleId_fkey";

ALTER TABLE "WorkspaceMember"
ADD CONSTRAINT "WorkspaceMember_workspaceId_customRoleId_fkey"
FOREIGN KEY ("workspaceId", "customRoleId")
REFERENCES "CustomRole"("workspaceId", "id")
ON DELETE RESTRICT
ON UPDATE CASCADE;
