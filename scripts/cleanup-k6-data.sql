-- ============================================================
-- K6 TEST DATA CLEANUP — My Workspace only
-- Real ma'lumotlar (demo-crmfy, sizning sozlamalaringiz) qoladi
-- Workspace, members, channels, sessions, configs — barchasi qoladi
-- ============================================================

\set WORKSPACE_ID 'cmmafbct80000fx0gzfxi8kal'

BEGIN;

-- ===============================================
-- 1-QADAM: Identify k6 records (temp tables)
-- ===============================================

CREATE TEMP TABLE k6_contact_ids AS
  SELECT id FROM "Contact"
  WHERE "workspaceId" = :'WORKSPACE_ID'
    AND email LIKE 'k6+%@example.com';

CREATE TEMP TABLE k6_lead_ids AS
  SELECT id FROM "Lead"
  WHERE "workspaceId" = :'WORKSPACE_ID'
    AND (email LIKE 'k6+%@example.com'
         OR "contactId" IN (SELECT id FROM k6_contact_ids));

CREATE TEMP TABLE k6_deal_ids AS
  SELECT id FROM "Deal"
  WHERE "workspaceId" = :'WORKSPACE_ID'
    AND ("contactId" IN (SELECT id FROM k6_contact_ids)
         OR "leadId" IN (SELECT id FROM k6_lead_ids)
         OR title LIKE 'Webhook: K6 Probe%'
         OR title LIKE 'k6 %'
         OR title LIKE 'K6 %');

CREATE TEMP TABLE k6_conversation_ids AS
  SELECT id FROM "Conversation"
  WHERE "workspaceId" = :'WORKSPACE_ID'
    AND ("contactId" IN (SELECT id FROM k6_contact_ids)
         OR "leadId" IN (SELECT id FROM k6_lead_ids)
         OR "dealId" IN (SELECT id FROM k6_deal_ids));

\echo '=== K6 IDENTIFICATION COUNTS ==='
SELECT 'k6_contacts'      AS entity, COUNT(*) FROM k6_contact_ids
UNION ALL SELECT 'k6_leads',         COUNT(*) FROM k6_lead_ids
UNION ALL SELECT 'k6_deals',         COUNT(*) FROM k6_deal_ids
UNION ALL SELECT 'k6_conversations', COUNT(*) FROM k6_conversation_ids;

-- ===============================================
-- 2-QADAM: Dependent records (leaf tables first)
-- ===============================================

\echo ''
\echo '=== DELETING DEPENDENT RECORDS ==='

-- M2M tables
WITH d AS (DELETE FROM "_DealObservers" WHERE "A" IN (SELECT id FROM k6_deal_ids) RETURNING 1)
SELECT '_DealObservers' AS tbl, COUNT(*) AS deleted FROM d;

-- Tasks + assignees
WITH del_task_ids AS (
  SELECT id FROM "Task"
  WHERE "workspaceId" = :'WORKSPACE_ID'
    AND ("contactId" IN (SELECT id FROM k6_contact_ids)
         OR "leadId" IN (SELECT id FROM k6_lead_ids)
         OR "dealId" IN (SELECT id FROM k6_deal_ids))
), d AS (
  DELETE FROM "_TaskAssignees" WHERE "A" IN (SELECT id FROM del_task_ids) RETURNING 1
)
SELECT '_TaskAssignees' AS tbl, COUNT(*) AS deleted FROM d;

WITH d AS (
  DELETE FROM "Task"
  WHERE "workspaceId" = :'WORKSPACE_ID'
    AND ("contactId" IN (SELECT id FROM k6_contact_ids)
         OR "leadId" IN (SELECT id FROM k6_lead_ids)
         OR "dealId" IN (SELECT id FROM k6_deal_ids))
  RETURNING 1
)
SELECT 'Task' AS tbl, COUNT(*) AS deleted FROM d;

-- Notes
WITH d AS (
  DELETE FROM "Note"
  WHERE "workspaceId" = :'WORKSPACE_ID'
    AND ("contactId" IN (SELECT id FROM k6_contact_ids)
         OR "leadId" IN (SELECT id FROM k6_lead_ids)
         OR "dealId" IN (SELECT id FROM k6_deal_ids))
  RETURNING 1
)
SELECT 'Note' AS tbl, COUNT(*) AS deleted FROM d;

-- Applications (no leadId column)
WITH d AS (
  DELETE FROM "Application"
  WHERE "workspaceId" = :'WORKSPACE_ID'
    AND ("contactId" IN (SELECT id FROM k6_contact_ids)
         OR "dealId" IN (SELECT id FROM k6_deal_ids))
  RETURNING 1
)
SELECT 'Application' AS tbl, COUNT(*) AS deleted FROM d;

-- CRM Documents and Payments
WITH d AS (
  DELETE FROM "CrmDocument"
  WHERE "workspaceId" = :'WORKSPACE_ID'
    AND ("contactId" IN (SELECT id FROM k6_contact_ids)
         OR "leadId" IN (SELECT id FROM k6_lead_ids)
         OR "dealId" IN (SELECT id FROM k6_deal_ids))
  RETURNING 1
)
SELECT 'CrmDocument' AS tbl, COUNT(*) AS deleted FROM d;

WITH d AS (
  DELETE FROM "CrmPaymentLink"
  WHERE "workspaceId" = :'WORKSPACE_ID'
    AND ("contactId" IN (SELECT id FROM k6_contact_ids)
         OR "leadId" IN (SELECT id FROM k6_lead_ids)
         OR "dealId" IN (SELECT id FROM k6_deal_ids))
  RETURNING 1
)
SELECT 'CrmPaymentLink' AS tbl, COUNT(*) AS deleted FROM d;

WITH d AS (
  DELETE FROM "CrmPayment"
  WHERE "workspaceId" = :'WORKSPACE_ID'
    AND ("contactId" IN (SELECT id FROM k6_contact_ids)
         OR "leadId" IN (SELECT id FROM k6_lead_ids)
         OR "dealId" IN (SELECT id FROM k6_deal_ids))
  RETURNING 1
)
SELECT 'CrmPayment' AS tbl, COUNT(*) AS deleted FROM d;

WITH d AS (
  DELETE FROM "CrmPaymentResource"
  WHERE "workspaceId" = :'WORKSPACE_ID'
    AND ("contactId" IN (SELECT id FROM k6_contact_ids)
         OR "leadId" IN (SELECT id FROM k6_lead_ids)
         OR "dealId" IN (SELECT id FROM k6_deal_ids))
  RETURNING 1
)
SELECT 'CrmPaymentResource' AS tbl, COUNT(*) AS deleted FROM d;

-- Customer Portal grants
WITH d AS (
  DELETE FROM "CustomerPortalAccessGrant"
  WHERE "workspaceId" = :'WORKSPACE_ID'
    AND "contactId" IN (SELECT id FROM k6_contact_ids)
  RETURNING 1
)
SELECT 'CustomerPortalAccessGrant' AS tbl, COUNT(*) AS deleted FROM d;

-- Internal stuff
WITH d AS (
  DELETE FROM "InternalChat"
  WHERE "workspaceId" = :'WORKSPACE_ID'
    AND ("contactId" IN (SELECT id FROM k6_contact_ids)
         OR "leadId" IN (SELECT id FROM k6_lead_ids)
         OR "dealId" IN (SELECT id FROM k6_deal_ids))
  RETURNING 1
)
SELECT 'InternalChat' AS tbl, COUNT(*) AS deleted FROM d;

WITH d AS (
  DELETE FROM "InternalFeedPost"
  WHERE "workspaceId" = :'WORKSPACE_ID'
    AND ("contactId" IN (SELECT id FROM k6_contact_ids)
         OR "leadId" IN (SELECT id FROM k6_lead_ids)
         OR "dealId" IN (SELECT id FROM k6_deal_ids))
  RETURNING 1
)
SELECT 'InternalFeedPost' AS tbl, COUNT(*) AS deleted FROM d;

WITH d AS (
  DELETE FROM "InternalMessage"
  WHERE "workspaceId" = :'WORKSPACE_ID'
    AND ("contactId" IN (SELECT id FROM k6_contact_ids)
         OR "leadId" IN (SELECT id FROM k6_lead_ids)
         OR "dealId" IN (SELECT id FROM k6_deal_ids))
  RETURNING 1
)
SELECT 'InternalMessage' AS tbl, COUNT(*) AS deleted FROM d;

-- Messages (FK to Conversation only, no direct contactId)
WITH d AS (
  DELETE FROM "Message"
  WHERE "workspaceId" = :'WORKSPACE_ID'
    AND "conversationId" IN (SELECT id FROM k6_conversation_ids)
  RETURNING 1
)
SELECT 'Message' AS tbl, COUNT(*) AS deleted FROM d;

-- Conversations
WITH d AS (DELETE FROM "Conversation" WHERE id IN (SELECT id FROM k6_conversation_ids) RETURNING 1)
SELECT 'Conversation' AS tbl, COUNT(*) AS deleted FROM d;

-- ContactIdentity
WITH d AS (
  DELETE FROM "ContactIdentity"
  WHERE "workspaceId" = :'WORKSPACE_ID'
    AND "contactId" IN (SELECT id FROM k6_contact_ids)
  RETURNING 1
)
SELECT 'ContactIdentity' AS tbl, COUNT(*) AS deleted FROM d;

-- ===============================================
-- 3-QADAM: Main entities
-- ===============================================

\echo ''
\echo '=== DELETING MAIN ENTITIES ==='

WITH d AS (DELETE FROM "Deal"    WHERE id IN (SELECT id FROM k6_deal_ids)    RETURNING 1)
SELECT 'Deal' AS tbl, COUNT(*) AS deleted FROM d;

WITH d AS (DELETE FROM "Lead"    WHERE id IN (SELECT id FROM k6_lead_ids)    RETURNING 1)
SELECT 'Lead' AS tbl, COUNT(*) AS deleted FROM d;

WITH d AS (DELETE FROM "Contact" WHERE id IN (SELECT id FROM k6_contact_ids) RETURNING 1)
SELECT 'Contact' AS tbl, COUNT(*) AS deleted FROM d;

-- ===============================================
-- 4-QADAM: Independent bulk tables (date-based)
-- ===============================================

\echo ''
\echo '=== DELETING BULK TABLES (by date range) ==='

-- WebformSubmission: May 16-17 spike (k6 batch)
WITH d AS (
  DELETE FROM "WebformSubmission"
  WHERE "workspaceId" = :'WORKSPACE_ID'
    AND "createdAt" >= '2026-05-16 00:00:00'
    AND "createdAt" <  '2026-05-18 00:00:00'
  RETURNING 1
)
SELECT 'WebformSubmission' AS tbl, COUNT(*) AS deleted FROM d;

-- TimelineEvent: spike period (k6) OR linked to deleted entities (already gone)
-- Since contact/lead/deal already deleted, TimelineEvent payload references them via entityId
-- We can safely delete events from the spike window for this workspace
WITH d AS (
  DELETE FROM "TimelineEvent"
  WHERE "workspaceId" = :'WORKSPACE_ID'
    AND "createdAt" >= '2026-05-16 00:00:00'
    AND "createdAt" <  '2026-05-18 00:00:00'
  RETURNING 1
)
SELECT 'TimelineEvent' AS tbl, COUNT(*) AS deleted FROM d;

-- OutboxEvent: all from spike (k6 generated them)
WITH d AS (
  DELETE FROM "OutboxEvent"
  WHERE "workspaceId" = :'WORKSPACE_ID'
    AND "createdAt" >= '2026-05-16 00:00:00'
    AND "createdAt" <  '2026-05-18 00:00:00'
  RETURNING 1
)
SELECT 'OutboxEvent' AS tbl, COUNT(*) AS deleted FROM d;

-- Notifications from k6 actions
WITH d AS (
  DELETE FROM "Notification"
  WHERE "workspaceId" = :'WORKSPACE_ID'
    AND "createdAt" >= '2026-05-16 00:00:00'
    AND "createdAt" <  '2026-05-18 00:00:00'
  RETURNING 1
)
SELECT 'Notification' AS tbl, COUNT(*) AS deleted FROM d;

-- ===============================================
-- 5-QADAM: AFTER STATE — qoldiganlar
-- ===============================================

\echo ''
\echo '=== AFTER STATE — MY WORKSPACE NIMA QOLDI ==='
SELECT 'Contact'           AS tbl, COUNT(*) FROM "Contact"           WHERE "workspaceId" = :'WORKSPACE_ID'
UNION ALL SELECT 'Lead',              COUNT(*) FROM "Lead"              WHERE "workspaceId" = :'WORKSPACE_ID'
UNION ALL SELECT 'Deal',              COUNT(*) FROM "Deal"              WHERE "workspaceId" = :'WORKSPACE_ID'
UNION ALL SELECT 'TimelineEvent',     COUNT(*) FROM "TimelineEvent"     WHERE "workspaceId" = :'WORKSPACE_ID'
UNION ALL SELECT 'WebformSubmission', COUNT(*) FROM "WebformSubmission" WHERE "workspaceId" = :'WORKSPACE_ID'
UNION ALL SELECT 'OutboxEvent',       COUNT(*) FROM "OutboxEvent"       WHERE "workspaceId" = :'WORKSPACE_ID'
UNION ALL SELECT 'Notification',      COUNT(*) FROM "Notification"      WHERE "workspaceId" = :'WORKSPACE_ID'
UNION ALL SELECT 'Conversation',      COUNT(*) FROM "Conversation"      WHERE "workspaceId" = :'WORKSPACE_ID'
UNION ALL SELECT 'Message',           COUNT(*) FROM "Message"           WHERE "workspaceId" = :'WORKSPACE_ID'
UNION ALL SELECT 'Pipeline (config)', COUNT(*) FROM "Pipeline"          WHERE "workspaceId" = :'WORKSPACE_ID'
UNION ALL SELECT 'Stage (config)',    COUNT(*) FROM "Stage"             WHERE "workspaceId" = :'WORKSPACE_ID'
UNION ALL SELECT 'WorkspaceMember',   COUNT(*) FROM "WorkspaceMember"   WHERE "workspaceId" = :'WORKSPACE_ID'
UNION ALL SELECT 'ChannelAccount',    COUNT(*) FROM "ChannelAccount"    WHERE "workspaceId" = :'WORKSPACE_ID'
UNION ALL SELECT 'TelegramSession',   COUNT(*) FROM "TelegramSession"   WHERE "workspaceId" = :'WORKSPACE_ID'
UNION ALL SELECT 'WhatsAppSession',   COUNT(*) FROM "WhatsAppSession"   WHERE "workspaceId" = :'WORKSPACE_ID';

\echo ''
\echo '=== DB JAMI HAJMI ==='
SELECT pg_size_pretty(pg_database_size(current_database())) AS db_size;

-- REAL DELETE: COMMIT
COMMIT;
