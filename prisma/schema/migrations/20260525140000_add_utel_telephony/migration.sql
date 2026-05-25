-- Utel IP telephony integration — Faza 1 (MVP)
-- Adds: Provider.utel value, CallDirection/CallStatus enums, UtelAccount + Call tables

-- ===== 1. ENUM UPDATES =====

-- Add 'utel' to Provider enum (must be committed before use)
ALTER TYPE "Provider" ADD VALUE IF NOT EXISTS 'utel';

-- Create new enums
DO $$ BEGIN
  CREATE TYPE "CallDirection" AS ENUM ('incoming', 'outgoing', 'internal');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "CallStatus" AS ENUM ('ringing', 'answered', 'missed', 'busy', 'ended', 'failed');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- ===== 2. CREATE UtelAccount TABLE =====

CREATE TABLE "UtelAccount" (
  "id"                    TEXT NOT NULL,
  "workspaceId"           TEXT NOT NULL,
  "channelAccountId"      TEXT NOT NULL,

  -- Utel server identification
  "subdomain"             TEXT NOT NULL,
  "domain"                TEXT NOT NULL,
  "apiBaseUrl"            TEXT NOT NULL,

  -- Auth credentials (encrypted)
  "email"                 TEXT NOT NULL,
  "passwordEncrypted"     TEXT NOT NULL,
  "accessTokenEncrypted"  TEXT,
  "tokenObtainedAt"       TIMESTAMP(3),

  -- Webhook config
  "webhookSecret"         TEXT NOT NULL,
  "webhookUrlConfigured"  BOOLEAN NOT NULL DEFAULT false,
  "configuredEvents"      TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],

  -- Default operator
  "defaultExtension"      TEXT,
  "defaultOwnerUserId"    TEXT,

  -- Status
  "status"                TEXT NOT NULL DEFAULT 'disconnected',
  "lastSyncAt"            TIMESTAMP(3),
  "lastError"             TEXT,

  "createdAt"             TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"             TIMESTAMP(3) NOT NULL,

  CONSTRAINT "UtelAccount_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "UtelAccount_channelAccountId_key" ON "UtelAccount"("channelAccountId");
CREATE UNIQUE INDEX "UtelAccount_workspaceId_channelAccountId_key" ON "UtelAccount"("workspaceId", "channelAccountId");
CREATE INDEX "UtelAccount_workspaceId_idx" ON "UtelAccount"("workspaceId");
CREATE INDEX "UtelAccount_domain_idx" ON "UtelAccount"("domain");

ALTER TABLE "UtelAccount"
  ADD CONSTRAINT "UtelAccount_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "UtelAccount"
  ADD CONSTRAINT "UtelAccount_workspaceId_channelAccountId_fkey"
  FOREIGN KEY ("workspaceId", "channelAccountId") REFERENCES "ChannelAccount"("workspaceId", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- ===== 3. CREATE Call TABLE =====

CREATE TABLE "Call" (
  "id"                    TEXT NOT NULL,
  "workspaceId"           TEXT NOT NULL,
  "channelAccountId"      TEXT NOT NULL,
  "conversationId"        TEXT,
  "contactId"             TEXT,
  "utelCallId"            TEXT NOT NULL,

  "direction"             "CallDirection" NOT NULL,
  "status"                "CallStatus" NOT NULL DEFAULT 'ringing',

  -- Numbers
  "callerNumber"          TEXT NOT NULL,
  "calledNumber"          TEXT NOT NULL,
  "externalNumber"        TEXT,
  "extension"             TEXT,
  "ownerUserId"           TEXT,

  -- Timing
  "startedAt"             TIMESTAMP(3) NOT NULL,
  "answeredAt"            TIMESTAMP(3),
  "endedAt"               TIMESTAMP(3),
  "durationSeconds"       INTEGER NOT NULL DEFAULT 0,
  "conversationSeconds"   INTEGER NOT NULL DEFAULT 0,

  -- Recording
  "recordingUrl"          TEXT,
  "recordingUtelUrl"      TEXT,
  "recordingDuration"     INTEGER,
  "recordingDownloadedAt" TIMESTAMP(3),

  -- Transfer
  "transferredFrom"       TEXT,
  "transferredTo"         TEXT,
  "transferType"          TEXT,

  -- Audit
  "raw"                   JSONB,

  "createdAt"             TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"             TIMESTAMP(3) NOT NULL,

  CONSTRAINT "Call_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Call_workspaceId_utelCallId_key" ON "Call"("workspaceId", "utelCallId");
CREATE INDEX "Call_workspaceId_startedAt_idx" ON "Call"("workspaceId", "startedAt" DESC);
CREATE INDEX "Call_workspaceId_contactId_startedAt_idx" ON "Call"("workspaceId", "contactId", "startedAt" DESC);
CREATE INDEX "Call_workspaceId_status_idx" ON "Call"("workspaceId", "status");
CREATE INDEX "Call_workspaceId_channelAccountId_startedAt_idx" ON "Call"("workspaceId", "channelAccountId", "startedAt" DESC);

ALTER TABLE "Call"
  ADD CONSTRAINT "Call_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Call"
  ADD CONSTRAINT "Call_workspaceId_channelAccountId_fkey"
  FOREIGN KEY ("workspaceId", "channelAccountId") REFERENCES "ChannelAccount"("workspaceId", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Call"
  ADD CONSTRAINT "Call_workspaceId_conversationId_fkey"
  FOREIGN KEY ("workspaceId", "conversationId") REFERENCES "Conversation"("workspaceId", "id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Call"
  ADD CONSTRAINT "Call_workspaceId_contactId_fkey"
  FOREIGN KEY ("workspaceId", "contactId") REFERENCES "Contact"("workspaceId", "id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Call"
  ADD CONSTRAINT "Call_ownerUserId_fkey"
  FOREIGN KEY ("ownerUserId") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
