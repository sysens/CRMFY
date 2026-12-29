import { Prisma } from "@prisma/client"

import { decryptSecret } from "@/lib/server/crypto"
import { prisma } from "@/lib/server/db"
import { logger } from "@/lib/server/logger"
import { uploadFile } from "@/lib/server/storage"
import { Provider } from "@/lib/shared/prisma-enums"

import { utelDownloadRecording } from "./client"
import { normalizeUtelDomain, normalizeUtelWebhookPayload } from "./payload"
import {
  persistUtelCallProjection,
  toInputJson,
  updateUtelRecordingProjection,
} from "./projection"
import type { UtelWebhookPayload } from "./types"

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
  }
  payload: UtelWebhookPayload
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

  const externalEventId = `${normalized.callId}:${normalized.eventName}`
  try {
    await prisma.webhookIdempotency.create({
      data: {
        workspaceId: input.account.workspaceId,
        provider: Provider.utel,
        externalEventId,
      },
    })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { callId: null, conversationId: null, skipped: true, reason: "duplicate" }
    }
    throw error
  }

  const result = await persistUtelCallProjection({
    account: {
      workspaceId: input.account.workspaceId,
      channelAccountId: input.account.channelAccountId,
      defaultOwnerUserId: input.account.defaultOwnerUserId,
    },
    normalized,
    raw: toInputJson(input.payload),
  })

  if (normalized.recordingUtelUrl) {
    void downloadAndStoreRecording({
      callId: result.callId,
      workspaceId: input.account.workspaceId,
      utelRecordingUrl: normalized.recordingUtelUrl,
      accessTokenEncrypted: input.account.accessTokenEncrypted,
    }).catch((error) => {
      logger.error(
        { err: error, callId: result.callId, workspaceId: input.account.workspaceId },
        "[utel] recording download failed",
      )
    })
  }

  return { callId: result.callId, conversationId: result.conversationId }
}

async function downloadAndStoreRecording(input: {
  callId: string
  workspaceId: string
  utelRecordingUrl: string
  accessTokenEncrypted: string | null
}) {
  if (!input.accessTokenEncrypted) {
    await markRecordingFailure(input.callId, "no_access_token")
    return
  }

  const token = decryptSecret(input.accessTokenEncrypted)
  if (!token) {
    await markRecordingFailure(input.callId, "decrypt_failed")
    return
  }

  try {
    const { buffer, contentType } = await utelDownloadRecording({
      recordingUrl: input.utelRecordingUrl,
      token,
    })

    const ext = recordingFileExtension(contentType)
    const key = `utel-recordings/${input.workspaceId}/${input.callId}.${ext}`
    const publicUrl = await uploadFile(buffer, key, contentType)

    await prisma.call.update({
      where: { id: input.callId },
      data: {
        recordingUrl: publicUrl,
        recordingDownloadedAt: new Date(),
        recordingLastError: null,
        recordingNextRetryAt: null,
      },
    })
    await updateUtelRecordingProjection({
      workspaceId: input.workspaceId,
      callId: input.callId,
      recordingUrl: publicUrl,
      mediaType: contentType,
    })

    logger.info(
      { callId: input.callId, sizeBytes: buffer.length, contentType },
      "[utel] recording downloaded and stored",
    )
  } catch (error) {
    const message = error instanceof Error ? error.message : "recording_download_failed"
    await markRecordingFailure(input.callId, message)
    throw error
  }
}

function recordingFileExtension(contentType: string): string {
  const type = contentType.toLowerCase()
  if (type.includes("mpeg") || type.includes("mp3")) return "mp3"
  if (type.includes("ogg") || type.includes("opus")) return "ogg"
  if (type.includes("mp4") || type.includes("m4a")) return "m4a"
  if (type.includes("aac")) return "aac"
  if (type.includes("flac")) return "flac"
  return "wav"
}

async function markRecordingFailure(callId: string, reason: string): Promise<void> {
  const nextRetryAt = new Date(Date.now() + 5 * 60 * 1000)
  await prisma.call.update({
    where: { id: callId },
    data: {
      recordingLastError: reason,
      recordingNextRetryAt: nextRetryAt,
      recordingRetryCount: { increment: 1 },
    },
  })
}
