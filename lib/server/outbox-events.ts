import { randomUUID } from "node:crypto"

import { OutboxEventStatus, Prisma, type OutboxEvent } from "@prisma/client"
import { PrismaClientKnownRequestError, type JsonValue } from "@prisma/client/runtime/client"
import { z } from "zod"

import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { logger } from "@/lib/server/logger"
import {
  publishWebformSideEffects,
  type PublishWebformSideEffectsInput,
} from "@/lib/server/webforms/side-effects"

const OUTBOX_EVENT_TYPES = {
  WEBFORM_SIDE_EFFECTS: "webform.side_effects",
} as const

const OUTBOX_WORKER_ID = `outbox:${process.pid}:${randomUUID()}`
const OUTBOX_PROCESSING_TIMEOUT_MS = 60_000
const OUTBOX_DEFAULT_BATCH_SIZE = 25
const OUTBOX_RETRY_BASE_DELAY_MS = 15_000
const OUTBOX_RETRY_MAX_DELAY_MS = 5 * 60_000

const leadPrioritySchema = z.enum(["low", "medium", "high"])

const webformSideEffectsPayloadSchema = z.object({
  workspaceId: z.string().min(1),
  webformId: z.string().min(1),
  webformName: z.string(),
  pipelineId: z.string().min(1),
  stageId: z.string().min(1),
  contactId: z.string().min(1),
  leadId: z.string().min(1),
  leadStatus: z.string().min(1).optional(),
  dealId: z.string().min(1).nullable(),
  leadName: z.string(),
  priority: leadPrioritySchema.nullable(),
  source: z.enum(["submit", "webhook"]),
  sourceLabel: z.enum(["Webform", "Webhook"]),
  emitFeedbackFormSubmitted: z.boolean(),
})

type WebformSideEffectsPayload = z.infer<typeof webformSideEffectsPayloadSchema>

export interface WebformSideEffectsOutboxRecord {
  type: string
  dedupeKey: string
  payloadJson: Prisma.InputJsonObject
}

export interface OutboxProcessResult {
  recovered: number
  processed: number
  retried: number
  failed: number
  skipped: number
}

interface ProcessOutboxOptions {
  limit?: number
}

function toWebformSideEffectsPayload(input: PublishWebformSideEffectsInput): Prisma.InputJsonObject {
  return {
    workspaceId: input.workspaceId,
    webformId: input.webformId,
    webformName: input.webformName,
    pipelineId: input.pipelineId,
    stageId: input.stageId,
    contactId: input.contactId,
    leadId: input.leadId,
    ...(input.leadStatus ? { leadStatus: input.leadStatus } : {}),
    dealId: input.dealId ?? null,
    leadName: input.leadName,
    priority: input.priority ?? null,
    source: input.source,
    sourceLabel: input.sourceLabel,
    emitFeedbackFormSubmitted: input.emitFeedbackFormSubmitted === true,
  }
}

function fromWebformSideEffectsPayload(payload: WebformSideEffectsPayload): PublishWebformSideEffectsInput {
  return {
    workspaceId: payload.workspaceId,
    webformId: payload.webformId,
    webformName: payload.webformName,
    pipelineId: payload.pipelineId,
    stageId: payload.stageId,
    contactId: payload.contactId,
    leadId: payload.leadId,
    leadStatus: payload.leadStatus,
    dealId: payload.dealId,
    leadName: payload.leadName,
    ...(payload.priority ? { priority: payload.priority } : {}),
    source: payload.source,
    sourceLabel: payload.sourceLabel,
    emitFeedbackFormSubmitted: payload.emitFeedbackFormSubmitted,
  }
}

function webformSideEffectsDedupeKey(input: PublishWebformSideEffectsInput): string {
  return `${OUTBOX_EVENT_TYPES.WEBFORM_SIDE_EFFECTS}:${input.source}:${input.leadId}`
}

export function createWebformSideEffectsOutboxRecord(
  input: PublishWebformSideEffectsInput
): WebformSideEffectsOutboxRecord {
  return {
    type: OUTBOX_EVENT_TYPES.WEBFORM_SIDE_EFFECTS,
    dedupeKey: webformSideEffectsDedupeKey(input),
    payloadJson: toWebformSideEffectsPayload(input),
  }
}

function errorMessage(error: Error | string | null | undefined): string {
  if (error instanceof Error) return error.message
  if (typeof error === "string") return error
  return "Unknown outbox error"
}

function truncateError(message: string): string {
  return message.length > 2000 ? `${message.slice(0, 1997)}...` : message
}

function nextRetryAt(attemptNumber: number): Date {
  const delayMs = Math.min(
    OUTBOX_RETRY_BASE_DELAY_MS * 2 ** Math.max(attemptNumber - 1, 0),
    OUTBOX_RETRY_MAX_DELAY_MS
  )
  return new Date(Date.now() + delayMs)
}

function handledEventCount(result: OutboxProcessResult): number {
  return result.processed + result.retried + result.failed + result.skipped
}

export async function enqueueWebformSideEffectsOutbox(
  db: TransactionClient,
  input: PublishWebformSideEffectsInput
): Promise<void> {
  try {
    const record = createWebformSideEffectsOutboxRecord(input)
    await db.outboxEvent.create({
      data: {
        workspaceId: input.workspaceId,
        type: record.type,
        dedupeKey: record.dedupeKey,
        payloadJson: record.payloadJson,
      },
    })
  } catch (error) {
    if (error instanceof PrismaClientKnownRequestError && error.code === "P2002") {
      logger.warn(
        {
          workspaceId: input.workspaceId,
          webformId: input.webformId,
          leadId: input.leadId,
        },
        "Duplicate webform side-effects outbox event skipped"
      )
      return
    }

    throw error
  }
}

async function processOutboxEvent(event: Pick<OutboxEvent, "type" | "payloadJson">): Promise<void> {
  if (event.type === OUTBOX_EVENT_TYPES.WEBFORM_SIDE_EFFECTS) {
    const payload = webformSideEffectsPayloadSchema.parse(event.payloadJson as JsonValue)
    await publishWebformSideEffects(fromWebformSideEffectsPayload(payload), {
      requireCriticalEvents: true,
    })
    return
  }

  throw new Error(`Unsupported outbox event type: ${event.type}`)
}

export async function recoverTimedOutOutboxEvents(
  timeoutMs: number = OUTBOX_PROCESSING_TIMEOUT_MS
): Promise<number> {
  const staleBefore = new Date(Date.now() - timeoutMs)
  const result = await prisma.outboxEvent.updateMany({
    where: {
      status: OutboxEventStatus.PROCESSING,
      lockedAt: { lt: staleBefore },
    },
    data: {
      status: OutboxEventStatus.PENDING,
      lockedAt: null,
      lockedBy: null,
      availableAt: new Date(),
      lastError: "Recovered stale processing outbox event",
    },
  })

  return result.count
}

export async function processOutboxEventsOnce(options: ProcessOutboxOptions = {}): Promise<OutboxProcessResult> {
  const limit = Math.max(1, Math.min(options.limit ?? OUTBOX_DEFAULT_BATCH_SIZE, 100))
  const recovered = await recoverTimedOutOutboxEvents()
  const now = new Date()
  const candidates = await prisma.outboxEvent.findMany({
    where: {
      status: OutboxEventStatus.PENDING,
      availableAt: { lte: now },
    },
    orderBy: [{ availableAt: "asc" }, { createdAt: "asc" }],
    take: limit,
  })

  const result: OutboxProcessResult = {
    recovered,
    processed: 0,
    retried: 0,
    failed: 0,
    skipped: 0,
  }

  for (const event of candidates) {
    const attemptNumber = event.attempts + 1
    const claim = await prisma.outboxEvent.updateMany({
      where: {
        id: event.id,
        status: OutboxEventStatus.PENDING,
      },
      data: {
        status: OutboxEventStatus.PROCESSING,
        attempts: { increment: 1 },
        lockedAt: new Date(),
        lockedBy: OUTBOX_WORKER_ID,
      },
    })

    if (claim.count !== 1) {
      result.skipped += 1
      continue
    }

    try {
      await processOutboxEvent(event)
      await prisma.outboxEvent.update({
        where: { id: event.id },
        data: {
          status: OutboxEventStatus.PROCESSED,
          processedAt: new Date(),
          lockedAt: null,
          lockedBy: null,
          lastError: null,
        },
      })
      result.processed += 1
    } catch (error) {
      const message = truncateError(errorMessage(error instanceof Error ? error : String(error)))
      const exhausted = attemptNumber >= event.maxAttempts
      await prisma.outboxEvent.update({
        where: { id: event.id },
        data: exhausted
          ? {
              status: OutboxEventStatus.FAILED,
              lockedAt: null,
              lockedBy: null,
              lastError: message,
            }
          : {
              status: OutboxEventStatus.PENDING,
              lockedAt: null,
              lockedBy: null,
              availableAt: nextRetryAt(attemptNumber),
              lastError: message,
            },
      })

      if (exhausted) {
        result.failed += 1
        logger.error({ err: error, outboxEventId: event.id }, "Outbox event failed permanently")
      } else {
        result.retried += 1
        logger.warn({ err: error, outboxEventId: event.id, attemptNumber }, "Outbox event scheduled for retry")
      }
    }
  }

  return result
}

let scheduledDrain = false

export function scheduleOutboxEventsProcessing(options: ProcessOutboxOptions = {}): void {
  if (scheduledDrain) return
  scheduledDrain = true

  setTimeout(() => {
    scheduledDrain = false
    void processOutboxEventsOnce(options)
      .then((result) => {
        const limit = Math.max(1, Math.min(options.limit ?? OUTBOX_DEFAULT_BATCH_SIZE, 100))
        if (handledEventCount(result) >= limit) {
          scheduleOutboxEventsProcessing(options)
        }
      })
      .catch((error) => {
        logger.error({ err: error }, "Scheduled outbox processing failed")
      })
  }, 0)
}

let workerTimer: ReturnType<typeof setInterval> | null = null
let workerRun: Promise<void> | null = null

export function startOutboxEventWorker(options: ProcessOutboxOptions & { intervalMs?: number } = {}): void {
  if (workerTimer) return

  const intervalMs = Math.max(options.intervalMs ?? 1000, 250)
  workerTimer = setInterval(() => {
    if (workerRun) return
    workerRun = processOutboxEventsOnce(options)
      .then(() => undefined)
      .catch((error) => {
        logger.error({ err: error }, "Outbox worker cycle failed")
      })
      .finally(() => {
        workerRun = null
      })
  }, intervalMs)

  logger.info({ intervalMs }, "[outbox] worker started")
}

/** Stops the timer and resolves once the cycle that is running now has finished. */
export async function stopOutboxEventWorker(): Promise<void> {
  if (!workerTimer) return
  clearInterval(workerTimer)
  workerTimer = null
  await workerRun
  logger.info("[outbox] worker stopped")
}
