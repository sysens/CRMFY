import { randomBytes } from "node:crypto"

import { Prisma } from "@prisma/client"

import { StageType, type StageType as StageTypeValue } from "@/lib/shared/prisma-enums"

import { prisma } from "@/lib/server/db"
import { ensureLeadSource } from "@/lib/server/lead-sources"
import { createWebformSideEffectsOutboxRecord } from "@/lib/server/outbox-events"
import { deriveLeadStatusFromStage } from "@/lib/server/webforms/lead-status"
import type { LeadPriority, PublishWebformSideEffectsInput } from "@/lib/server/webforms/side-effects"

const LOAD_TEST_CACHE_TTL_MS = 60_000
const WEBHOOK_LEAD_SOURCE_SLUG = "webhook"
const WEBHOOK_LEAD_SOURCE_NAME = "Webhook"

interface CachedPromise<T> {
  expiresAt: number
  value: Promise<T>
}

interface LeadSourceRef {
  id: string
}

interface WebhookIngestionStage {
  id: string
  name: string
  stageType: StageTypeValue
}

export interface WebhookIngestionWebform {
  id: string
  workspaceId: string
  name: string
  pipelineId: string
  stageId: string
  stage: WebhookIngestionStage | null
}

interface InsertAuthorizedLoadTestWebhookInput {
  webform: WebhookIngestionWebform
  payloadJson: Prisma.InputJsonObject
  name: string
  email: string | null
  phone: string | null
  priority: LeadPriority
}

export interface InsertWebhookResult {
  contactId: string
  dealId: string
  leadId: string
  priority: LeadPriority
}

interface InsertedIdRow {
  contactId: string
  dealId: string
  leadId: string
}

const webformCache = new Map<string, CachedPromise<WebhookIngestionWebform | null>>()
const leadSourceCache = new Map<string, CachedPromise<LeadSourceRef>>()

function cached<T>(cache: Map<string, CachedPromise<T>>, key: string, loader: () => Promise<T>): Promise<T> {
  const now = Date.now()
  const existing = cache.get(key)
  if (existing && existing.expiresAt > now) return existing.value

  const value = loader()
  cache.set(key, { expiresAt: now + LOAD_TEST_CACHE_TTL_MS, value })
  void value.catch(() => {
    if (cache.get(key)?.value === value) {
      cache.delete(key)
    }
  })

  return value
}

function createCuidLike(): string {
  return `c${Date.now().toString(36)}${randomBytes(12).toString("hex")}`
}

function stringifyJson(value: Prisma.InputJsonObject): string {
  const serialized = JSON.stringify(value)
  if (serialized === undefined) {
    throw new Error("Webhook JSON payload could not be serialized")
  }

  return serialized
}

async function loadWebhookIngestionWebform(webformId: string): Promise<WebhookIngestionWebform | null> {
  const webform = await prisma.webform.findFirst({
    where: {
      id: webformId,
      enabled: true,
      deletedAt: null,
    },
    select: {
      id: true,
      workspaceId: true,
      name: true,
      pipelineId: true,
      stageId: true,
      stage: {
        select: {
          id: true,
          name: true,
          stageType: true,
        },
      },
    },
  })

  if (!webform) return null

  return {
    id: webform.id,
    workspaceId: webform.workspaceId,
    name: webform.name,
    pipelineId: webform.pipelineId,
    stageId: webform.stageId,
    stage: webform.stage
      ? {
          id: webform.stage.id,
          name: webform.stage.name,
          stageType: webform.stage.stageType as StageTypeValue,
        }
      : null,
  }
}

export function findWebhookIngestionWebform(
  webformId: string,
  options: { useLoadTestCache?: boolean } = {}
): Promise<WebhookIngestionWebform | null> {
  if (!options.useLoadTestCache) {
    return loadWebhookIngestionWebform(webformId)
  }

  return cached(webformCache, webformId, () => loadWebhookIngestionWebform(webformId))
}

async function loadWebhookLeadSource(workspaceId: string): Promise<LeadSourceRef> {
  const existing = await prisma.leadSource.findFirst({
    where: { workspaceId, slug: WEBHOOK_LEAD_SOURCE_SLUG },
    select: { id: true, active: true, deletedAt: true, name: true },
  })

  if (
    existing &&
    existing.active &&
    existing.deletedAt === null &&
    existing.name === WEBHOOK_LEAD_SOURCE_NAME
  ) {
    return { id: existing.id }
  }

  const source = await ensureLeadSource(workspaceId, WEBHOOK_LEAD_SOURCE_SLUG, WEBHOOK_LEAD_SOURCE_NAME)
  return { id: source.id }
}

function findWebhookLeadSource(workspaceId: string): Promise<LeadSourceRef> {
  return cached(leadSourceCache, workspaceId, () => loadWebhookLeadSource(workspaceId))
}

function stageForStatus(webform: WebhookIngestionWebform): WebhookIngestionStage {
  return webform.stage ?? { id: webform.stageId, name: "", stageType: StageType.normal }
}

export async function insertAuthorizedLoadTestWebhookSubmission(
  input: InsertAuthorizedLoadTestWebhookInput
): Promise<InsertWebhookResult> {
  const contactId = createCuidLike()
  const leadId = createCuidLike()
  const dealId = createCuidLike()
  const submissionId = createCuidLike()
  const timelineEventId = createCuidLike()
  const outboxEventId = createCuidLike()
  const leadSource = await findWebhookLeadSource(input.webform.workspaceId)
  const leadTitle = `Webhook: ${input.name}`
  const leadStatus = deriveLeadStatusFromStage(stageForStatus(input.webform))
  const payloadJson = stringifyJson(input.payloadJson)
  const timelinePayload: Prisma.InputJsonObject = {
    contactId,
    dealId,
    payload: input.payloadJson,
    priority: input.priority,
    webformId: input.webform.id,
    webformName: input.webform.name,
  }
  const outboxInput: PublishWebformSideEffectsInput = {
    workspaceId: input.webform.workspaceId,
    webformId: input.webform.id,
    webformName: input.webform.name,
    pipelineId: input.webform.pipelineId,
    stageId: input.webform.stageId,
    contactId,
    leadId,
    dealId,
    leadName: input.name,
    priority: input.priority,
    source: "webhook",
    sourceLabel: "Webhook",
    emitFeedbackFormSubmitted: false,
  }
  const outboxRecord = createWebformSideEffectsOutboxRecord(outboxInput)
  const outboxPayloadJson = stringifyJson(outboxRecord.payloadJson)
  const timelinePayloadJson = stringifyJson(timelinePayload)

  const rows = await prisma.$queryRaw<InsertedIdRow[]>`
    WITH existing_contact AS (
      SELECT "id"
      FROM "Contact"
      WHERE "workspaceId" = ${input.webform.workspaceId}
        AND (
          (${input.phone}::text IS NOT NULL AND "phone" = ${input.phone})
          OR (${input.email}::text IS NOT NULL AND "email" = ${input.email})
        )
      ORDER BY "createdAt" ASC
      LIMIT 1
    ),
    inserted_contact AS (
      INSERT INTO "Contact" ("id", "workspaceId", "name", "phone", "email", "leadSourceId", "createdAt")
      SELECT ${contactId}, ${input.webform.workspaceId}, ${input.name}, ${input.phone}, ${input.email},
             ${leadSource.id}, NOW()
      WHERE NOT EXISTS (SELECT 1 FROM existing_contact)
      RETURNING "id"
    ),
    selected_contact AS (
      SELECT "id" FROM inserted_contact
      UNION ALL
      SELECT "id" FROM existing_contact
      LIMIT 1
    ),
    inserted_lead AS (
      INSERT INTO "Lead" ("id", "workspaceId", "contactId", "title", "name", "phone", "email",
                          "leadSourceId", "status", "createdAt", "updatedAt", "statusChangedAt", "boardOrder")
      SELECT ${leadId}, ${input.webform.workspaceId}, "id", ${leadTitle}, ${input.name}, ${input.phone},
             ${input.email}, ${leadSource.id}, ${leadStatus}, NOW(), NOW(), NOW(), 0
      FROM selected_contact
      RETURNING "id"
    ),
    inserted_deal AS (
      INSERT INTO "Deal" ("id", "workspaceId", "pipelineId", "stageId", "contactId", "leadId", "title",
                          "leadSourceId", "valueCents", "currency", "status", "priority", "tags",
                          "createdAt", "stageChangedAt", "boardOrder", "version")
      SELECT ${dealId}, ${input.webform.workspaceId}, ${input.webform.pipelineId}, ${input.webform.stageId},
             (SELECT "id" FROM selected_contact), "id", ${leadTitle}, ${leadSource.id}, 0, 'USD', 'open',
             'medium', ARRAY[]::text[], NOW(), NOW(), 0, 1
      FROM inserted_lead
      RETURNING "id"
    ),
    inserted_submission AS (
      INSERT INTO "WebformSubmission" ("id", "workspaceId", "webformId", "payloadJson", "createdAt")
      VALUES (${submissionId}, ${input.webform.workspaceId}, ${input.webform.id}, ${payloadJson}::jsonb, NOW())
      RETURNING "id"
    ),
    inserted_timeline AS (
      INSERT INTO "TimelineEvent" ("id", "workspaceId", "entityType", "entityId", "type", "payloadJson", "createdAt")
      SELECT ${timelineEventId}, ${input.webform.workspaceId}, 'lead'::"TimelineEntityType", "id",
             'webform_webhook_submission', ${timelinePayloadJson}::jsonb, NOW()
      FROM inserted_lead
      RETURNING "id"
    ),
    inserted_outbox AS (
      INSERT INTO "OutboxEvent" ("id", "workspaceId", "type", "dedupeKey", "status", "payloadJson", "attempts",
                                 "maxAttempts", "availableAt", "createdAt", "updatedAt")
      VALUES (${outboxEventId}, ${input.webform.workspaceId}, ${outboxRecord.type}, ${outboxRecord.dedupeKey},
              'PENDING'::"OutboxEventStatus", ${outboxPayloadJson}::jsonb, 0, 5, NOW(), NOW(), NOW())
      ON CONFLICT ("dedupeKey") DO NOTHING
      RETURNING "id"
    )
    SELECT (SELECT "id" FROM selected_contact) AS "contactId",
           (SELECT "id" FROM inserted_deal) AS "dealId",
           (SELECT "id" FROM inserted_lead) AS "leadId"
  `

  const inserted = rows[0]
  if (!inserted) {
    throw new Error("Authorized load-test webhook insertion returned no ids")
  }

  return {
    contactId: inserted.contactId,
    dealId: inserted.dealId,
    leadId: inserted.leadId,
    priority: input.priority,
  }
}
