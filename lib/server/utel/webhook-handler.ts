import { createHash } from "crypto"

import { Prisma } from "@prisma/client"

import { prisma } from "@/lib/server/db"
import { logger } from "@/lib/server/logger"
import { uploadFile } from "@/lib/server/storage"
import { Provider } from "@/lib/shared/prisma-enums"

import { recordingFileExtension, utelDownloadRecording } from "./client"
import { normalizeUtelDomain, normalizeUtelWebhookPayload } from "./payload"
import {
  persistUtelCallProjection,
  toInputJson,
  updateUtelRecordingProjection,
  type PersistUtelCallResult,
} from "./projection"
import { withUtelToken } from "./service"
import type { UtelWebhookEvent, UtelWebhookPayload } from "./types"

/** Bitta qo'ng'iroqda faqat bir marta keladigan event'lar. */
const ONCE_PER_CALL_EVENTS = new Set<UtelWebhookEvent>(["call_started", "call_ended", "call_saved"])

/**
 * dial_* va transfer event'lari bitta qo'ng'iroqda bir necha marta keladi (navbat, guruh, A→B→C),
 * shuning uchun ular payload bo'yicha farqlanadi; aynan takroriy yetkazish baribir "duplicate" bo'ladi.
 */
function utelExternalEventId(callId: string, payload: UtelWebhookPayload): string {
  const base = `${callId}:${payload.data.name}`
  if (ONCE_PER_CALL_EVENTS.has(payload.data.name)) return base
  return `${base}:${createHash("sha256").update(JSON.stringify(payload)).digest("hex")}`
}

export async function resolveUtelAccountBySecret(secret: string) {
  if (!secret) return null
  return prisma.utelAccount.findMany({
    where: { webhookSecret: secret },
    include: {
      channelAccount: { select: { id: true, name: true, workspaceId: true, status: true } },
    },
  })
}

interface ProcessResult {
  callId: string | null
  conversationId: string | null
  skipped?: boolean
  reason?: string
}

interface ProcessUtelWebhookInput {
  account: {
    id: string
    workspaceId: string
    channelAccountId: string
    domain: string
    apiBaseUrl: string
    accessTokenEncrypted: string | null
    defaultOwnerUserId: string | null
    defaultExtension: string | null
  }
  payload: UtelWebhookPayload
  /** Navbatdan qayta urinish: xato paytida bo'shatilmay qolgan kalit event'ni "duplicate" qilib to'xtatmaydi. */
  isRetry?: boolean
}

export async function processUtelWebhook(input: ProcessUtelWebhookInput): Promise<ProcessResult> {
  const normalized = normalizeUtelWebhookPayload(input.payload)
  const expectedDomain = normalizeUtelDomain(input.account.domain)

  if (!normalized.eventName) {
    return { callId: null, conversationId: null, skipped: true, reason: "no_event_name" }
  }

  if (normalized.domain && expectedDomain && normalized.domain !== expectedDomain) {
    logger.warn(
      {
        expectedDomain,
        gotDomain: normalized.domain,
        workspaceId: input.account.workspaceId,
      },
      "[utel] webhook domain mismatch",
    )
    return { callId: null, conversationId: null, skipped: true, reason: "domain_mismatch" }
  }

  if (!normalized.callId) {
    return { callId: null, conversationId: null, skipped: true, reason: "no_call_id" }
  }

  const externalEventId = utelExternalEventId(normalized.callId, input.payload)
  try {
    await prisma.webhookIdempotency.create({
      data: {
        workspaceId: input.account.workspaceId,
        provider: Provider.utel,
        externalEventId,
      },
    })
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) throw error
    if (!input.isRetry) return { callId: null, conversationId: null, skipped: true, reason: "duplicate" }
  }

  let result: PersistUtelCallResult
  try {
    result = await persistUtelCallProjection({
      account: {
        workspaceId: input.account.workspaceId,
        channelAccountId: input.account.channelAccountId,
        defaultOwnerUserId: input.account.defaultOwnerUserId,
        defaultExtension: input.account.defaultExtension,
      },
      normalized,
      raw: toInputJson(input.payload),
    })
  } catch (error) {
    // Event saqlanmadi: qayta yetkazilganda "duplicate" deb tashlab yuborilmasin.
    await prisma.webhookIdempotency
      .deleteMany({
        where: { workspaceId: input.account.workspaceId, provider: Provider.utel, externalEventId },
      })
      .catch((cleanupError) => {
        logger.error({ err: cleanupError, externalEventId }, "[utel] failed to release webhook idempotency key")
      })
    throw error
  }

  if (normalized.recordingUtelUrl) {
    void downloadCallRecording(result.callId, input.account).catch((error) => {
      logger.error(
        { err: error, callId: result.callId, workspaceId: input.account.workspaceId },
        "[utel] recording download failed",
      )
    })
  }

  return { callId: result.callId, conversationId: result.conversationId }
}

/** 5, 10, 20 ... 320 daqiqa oraliq bilan jami ~10 soat urinadi. */
export const UTEL_RECORDING_MAX_ATTEMPTS = 8
const RECORDING_RETRY_BASE_MS = 5 * 60 * 1000
const RECORDING_RETRY_BATCH = 3

type RecordingAccount = Parameters<typeof withUtelToken>[0]

async function downloadCallRecording(callId: string, account: RecordingAccount): Promise<boolean> {
  const call = await prisma.call.findFirst({
    where: { id: callId, workspaceId: account.workspaceId, recordingUrl: null },
    select: { recordingUtelUrl: true, recordingRetryCount: true },
  })
  const recordingUrl = call?.recordingUtelUrl
  if (!call || !recordingUrl) return false

  // Urinish atomik band qilinadi: webhook va cron bitta yozuvni parallel yuklamaydi.
  const claimed = await prisma.call.updateMany({
    where: { id: callId, recordingUrl: null, recordingRetryCount: call.recordingRetryCount },
    data: {
      recordingRetryCount: { increment: 1 },
      recordingNextRetryAt: new Date(Date.now() + RECORDING_RETRY_BASE_MS * 2 ** call.recordingRetryCount),
    },
  })
  if (claimed.count === 0) return false

  try {
    const { buffer, contentType } = await withUtelToken(account, (token) =>
      utelDownloadRecording({ recordingUrl, token }),
    )

    const ext = recordingFileExtension(contentType)
    const key = `utel-recordings/${account.workspaceId}/${callId}.${ext}`
    const publicUrl = await uploadFile(buffer, key, contentType)

    await prisma.call.update({
      where: { id: callId },
      data: {
        recordingUrl: publicUrl,
        recordingDownloadedAt: new Date(),
        recordingLastError: null,
        recordingNextRetryAt: null,
      },
    })
    await updateUtelRecordingProjection({
      workspaceId: account.workspaceId,
      callId,
      recordingUrl: publicUrl,
      mediaType: contentType,
    })

    logger.info({ callId, sizeBytes: buffer.length, contentType }, "[utel] recording downloaded and stored")
    return true
  } catch (error) {
    const recordingLastError = error instanceof Error ? error.message : "recording_download_failed"
    await prisma.call.update({ where: { id: callId }, data: { recordingLastError } })
    logger.warn({ err: error, callId, workspaceId: account.workspaceId }, "[utel] recording download failed")
    return false
  }
}

/** Yuklanmagan yozuvlarni (birinchi urinishi xato bo'lgan yoki tarixdan kelgan) cron orqali yuklaydi. */
export async function processPendingUtelRecordings(): Promise<number> {
  const calls = await prisma.call.findMany({
    where: {
      recordingUrl: null,
      recordingUtelUrl: { not: null },
      recordingRetryCount: { lt: UTEL_RECORDING_MAX_ATTEMPTS },
      OR: [{ recordingNextRetryAt: null }, { recordingNextRetryAt: { lte: new Date() } }],
      channelAccount: {
        status: { in: ["connected", "active"] },
        // "error" — parol rad etilgan: akkaunt qayta ulanmaguncha urinishlar behuda sarflanmaydi.
        utelAccount: { status: "connected" },
      },
    },
    select: {
      id: true,
      channelAccount: {
        select: {
          utelAccount: { select: { workspaceId: true, channelAccountId: true, accessTokenEncrypted: true } },
        },
      },
    },
    orderBy: { startedAt: "desc" },
    take: RECORDING_RETRY_BATCH,
  })

  const stored = await Promise.all(
    calls.map((call) => {
      const account = call.channelAccount.utelAccount
      return account ? downloadCallRecording(call.id, account) : false
    }),
  )
  return stored.filter(Boolean).length
}
