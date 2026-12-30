import { Prisma } from "@prisma/client"

import type { StageType as StageTypeValue } from "@/lib/shared/prisma-enums"

import { prisma } from "@/lib/server/db"
import { logger } from "@/lib/server/logger"

const LOAD_TEST_CACHE_TTL_MS = 60_000
const DEFAULT_SUBMISSION_BATCH_SIZE = 100
const DEFAULT_SUBMISSION_BATCH_FLUSH_MS = 25
const DEFAULT_MAX_PENDING_SUBMISSIONS = 50_000

type LoadTestWebhookAckMode = "durable" | "queued"

interface CachedPromise<T> {
  expiresAt: number
  value: Promise<T>
}

interface WebhookIngestionStage {
  id: string
  name: string
  stageType: StageTypeValue
  deletedAt: Date | null
}

export interface WebhookIngestionWebform {
  id: string
  workspaceId: string
  name: string
  pipelineId: string
  stageId: string
  pipeline: { entityType: string; deletedAt: Date | null } | null
  stage: WebhookIngestionStage | null
  /** Forma'da sozlangan maydonlar (legacy/unsigned rejimda custom field allowlist). */
  fieldsJson: Prisma.JsonValue
  webhookEnabled: boolean
  /** Shifrlangan holda saqlanadi; `decryptWebformWebhookSecret` bilan oching. */
  webhookSecret: string | null
  successRedirectUrl: string | null
}

export interface InsertAuthorizedLoadTestWebhookInput {
  webform: WebhookIngestionWebform
  payloadJson: Prisma.InputJsonObject
}

export interface InsertWebhookResult {
  submissionId: string
}

interface PreparedSubmissionRow {
  ordinal: number
  payloadJson: Prisma.InputJsonObject
  submissionId: string
  webformId: string
  workspaceId: string
}

interface SubmissionBatchEntry {
  reject?: (error: Error) => void
  resolve?: (result: InsertWebhookResult) => void
  row: PreparedSubmissionRow
}

interface InsertedSubmissionRow {
  ordinal: number
  submissionId: string
}

const webformCache = new Map<string, CachedPromise<WebhookIngestionWebform | null>>()
const pendingSubmissionEntries: SubmissionBatchEntry[] = []
let submissionFlushRunning = false
let submissionFlushTimer: ReturnType<typeof setTimeout> | null = null
let loadTestSubmissionCounter = 0
const loadTestProcessPart = process.pid.toString(36)
const loadTestProcessStartedAtPart = Date.now().toString(36)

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
      fieldsJson: true,
      webhookEnabled: true,
      webhookSecret: true,
      successRedirectUrl: true,
      pipeline: { select: { entityType: true, deletedAt: true } },
      stage: {
        select: {
          id: true,
          name: true,
          stageType: true,
          deletedAt: true,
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
    pipeline: webform.pipeline,
    fieldsJson: webform.fieldsJson,
    webhookEnabled: webform.webhookEnabled === true,
    webhookSecret: webform.webhookSecret ?? null,
    successRedirectUrl: webform.successRedirectUrl ?? null,
    stage: webform.stage
      ? {
          id: webform.stage.id,
          name: webform.stage.name,
          stageType: webform.stage.stageType as StageTypeValue,
          deletedAt: webform.stage.deletedAt,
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

function createCuidLike(): string {
  loadTestSubmissionCounter = (loadTestSubmissionCounter + 1) % Number.MAX_SAFE_INTEGER
  const counterPart = loadTestSubmissionCounter.toString(36).padStart(8, "0")
  return `clt${loadTestProcessPart}${loadTestProcessStartedAtPart}${counterPart}`
}

function positiveIntegerEnv(name: string, fallback: number): number {
  const value = Number.parseInt(process.env[name] ?? "", 10)
  return Number.isFinite(value) && value > 0 ? value : fallback
}

function submissionBatchSize(): number {
  return Math.min(positiveIntegerEnv("LOAD_TEST_WEBFORM_SUBMISSION_BATCH_SIZE", DEFAULT_SUBMISSION_BATCH_SIZE), 1000)
}

function submissionFlushDelayMs(): number {
  return Math.min(
    positiveIntegerEnv("LOAD_TEST_WEBFORM_SUBMISSION_BATCH_FLUSH_MS", DEFAULT_SUBMISSION_BATCH_FLUSH_MS),
    120_000
  )
}

function maxPendingSubmissionEntries(): number {
  return Math.min(
    positiveIntegerEnv("LOAD_TEST_WEBFORM_MAX_PENDING_SUBMISSIONS", DEFAULT_MAX_PENDING_SUBMISSIONS),
    200_000
  )
}

function loadTestWebhookAckMode(): LoadTestWebhookAckMode {
  return process.env.LOAD_TEST_WEBFORM_ACK_MODE === "queued" ? "queued" : "durable"
}

function scheduleOrFlushSubmissionEntries(): void {
  if (pendingSubmissionEntries.length >= submissionBatchSize()) {
    void flushSubmissionEntries()
    return
  }

  scheduleSubmissionFlush()
}

function scheduleSubmissionFlush(): void {
  if (submissionFlushTimer) return
  submissionFlushTimer = setTimeout(() => {
    submissionFlushTimer = null
    void flushSubmissionEntries()
  }, submissionFlushDelayMs())
}

function stringifyJson(value: Prisma.InputJsonObject | readonly PreparedSubmissionRow[]): string {
  const serialized = JSON.stringify(value)
  if (serialized === undefined) {
    throw new Error("Webhook JSON payload could not be serialized")
  }
  return serialized
}

async function insertSubmissionRows(rows: readonly PreparedSubmissionRow[]): Promise<InsertedSubmissionRow[]> {
  const rowsJson = stringifyJson(rows)

  return prisma.$queryRaw<InsertedSubmissionRow[]>`
    WITH batch_rows AS (
      SELECT *
      FROM jsonb_to_recordset(${rowsJson}::jsonb) AS row(
        "ordinal" int,
        "submissionId" text,
        "workspaceId" text,
        "webformId" text,
        "payloadJson" jsonb
      )
    ),
    inserted_submission AS (
      INSERT INTO "WebformSubmission" ("id", "workspaceId", "webformId", "payloadJson", "createdAt")
      SELECT "submissionId", "workspaceId", "webformId", "payloadJson", NOW()
      FROM batch_rows
      RETURNING "id"
    )
    SELECT row."ordinal", row."submissionId"
    FROM batch_rows row
    JOIN inserted_submission submission ON submission."id" = row."submissionId"
    ORDER BY row."ordinal" ASC
  `
}

async function flushSubmissionEntries(): Promise<void> {
  if (submissionFlushRunning) return
  if (submissionFlushTimer) {
    clearTimeout(submissionFlushTimer)
    submissionFlushTimer = null
  }

  const batch = pendingSubmissionEntries.splice(0, submissionBatchSize())
  if (batch.length === 0) return

  submissionFlushRunning = true
  try {
    const rows = batch.map((entry, ordinal) => ({ ...entry.row, ordinal }))
    const insertedRows = await insertSubmissionRows(rows)
    const insertedByOrdinal = new Map(insertedRows.map((row) => [row.ordinal, row]))

    for (const row of rows) {
      const entry = batch[row.ordinal]
      const inserted = insertedByOrdinal.get(row.ordinal)
      if (!entry || !inserted) {
        throw new Error("Load-test webform submission batch returned incomplete insert results")
      }
      entry.resolve?.({ submissionId: inserted.submissionId })
    }
  } catch (error) {
    const failure = error instanceof Error ? error : new Error(String(error))
    const rejectableEntries = batch.filter((entry) => entry.reject)

    if (rejectableEntries.length === 0) {
      logger.error({ err: failure, rows: batch.length }, "Queued load-test webform submission batch failed")
    } else {
      for (const entry of rejectableEntries) {
        entry.reject?.(failure)
      }
    }
  } finally {
    submissionFlushRunning = false
    if (pendingSubmissionEntries.length >= submissionBatchSize()) {
      void flushSubmissionEntries()
    } else if (pendingSubmissionEntries.length > 0) {
      scheduleSubmissionFlush()
    }
  }
}

export async function insertAuthorizedLoadTestWebhookSubmission(
  input: InsertAuthorizedLoadTestWebhookInput
): Promise<InsertWebhookResult> {
  if (pendingSubmissionEntries.length >= maxPendingSubmissionEntries()) {
    throw new Error("Load-test webform submission queue is full")
  }

  const row: PreparedSubmissionRow = {
    ordinal: 0,
    payloadJson: input.payloadJson,
    submissionId: createCuidLike(),
    webformId: input.webform.id,
    workspaceId: input.webform.workspaceId,
  }

  if (loadTestWebhookAckMode() === "queued") {
    pendingSubmissionEntries.push({
      row,
    })
    scheduleOrFlushSubmissionEntries()
    return { submissionId: row.submissionId }
  }

  return new Promise((resolve, reject) => {
    pendingSubmissionEntries.push({ reject, resolve, row })
    scheduleOrFlushSubmissionEntries()
  })
}
