-- Integration disconnect is now a soft disconnect: the ChannelAccount row (and therefore all
-- conversations, messages and calls) is kept; tokens/sessions are cleared and
-- status = 'disconnected', disconnectedAt = now().
ALTER TABLE "ChannelAccount" ADD COLUMN IF NOT EXISTS "disconnectedAt" TIMESTAMP(3);

-- No backfill on purpose: disconnectedAt marks an explicit user disconnect only; legacy
-- "disconnected" rows may be provider-side failures that should still be surfaced.

-- Conversation -> ChannelAccount: ON DELETE CASCADE wiped the whole chat history on a hard
-- delete. NO ACTION blocks hard-deleting an account that still has history, while workspace
-- deletion (which cascades to both tables in the same statement) keeps working because
-- NO ACTION is checked at the end of the statement.
ALTER TABLE "Conversation"
  DROP CONSTRAINT IF EXISTS "Conversation_workspaceId_channelAccountId_fkey";

ALTER TABLE "Conversation"
  ADD CONSTRAINT "Conversation_workspaceId_channelAccountId_fkey"
  FOREIGN KEY ("workspaceId", "channelAccountId")
  REFERENCES "ChannelAccount"("workspaceId", "id")
  ON DELETE NO ACTION
  ON UPDATE CASCADE
  NOT VALID;

ALTER TABLE "Conversation"
  VALIDATE CONSTRAINT "Conversation_workspaceId_channelAccountId_fkey";

-- Call -> ChannelAccount: same protection for call history.
ALTER TABLE "Call"
  DROP CONSTRAINT IF EXISTS "Call_workspaceId_channelAccountId_fkey";

ALTER TABLE "Call"
  ADD CONSTRAINT "Call_workspaceId_channelAccountId_fkey"
  FOREIGN KEY ("workspaceId", "channelAccountId")
  REFERENCES "ChannelAccount"("workspaceId", "id")
  ON DELETE NO ACTION
  ON UPDATE CASCADE
  NOT VALID;

ALTER TABLE "Call"
  VALIDATE CONSTRAINT "Call_workspaceId_channelAccountId_fkey";
