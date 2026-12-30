import { randomUUID } from "node:crypto"

import { prisma } from "@/lib/server/db"
import { emitEventOrThrow, recordTimelineEvent, type AppEvent, type TimelineEventInput } from "@/lib/server/events"
import { logger } from "@/lib/server/logger"
import { createQueue } from "@/lib/server/queue"
import { broadcastConversationUpdated } from "@/lib/server/realtime"
import { redis } from "@/lib/server/redis"
import { generateUnguessableStorageSegment, uploadFile } from "@/lib/server/storage"
import { downloadPublicRecording, recordingFileExtension } from "@/lib/server/utel/client"

export const SIP_RECORDING_QUEUE = "sip-recording"

export type SipRecordingJob = {
  workspaceId: string
  conversationId: string
  messageId: string
  recordingUrl: string
}

// ATS yozuvni qo'ng'iroq tugagach bir oz kechikib tayyorlashi mumkin: jami ~10 daqiqa urinadi.
const MAX_ATTEMPTS = 8

/** O'tkazib yuborilgan qo'ng'iroq xabari: navbatdagi keyingi operator javob bermasagina yuboriladi. */
export type SipMissedCallJob = {
  missedCallToken: string
  workspaceId: string
  messageId: string
  event: AppEvent
  timeline: TimelineEventInput
}

const MISSED_CALL_KEY_TTL_SECONDS = 24 * 60 * 60
const MISSED_CALL_REPORTED = "reported"
const missedCallKey = (messageId: string) => `sip:missed-call:${messageId}`

// Bitta navbat: yozuv va kechiktirilgan "missed" vazifalarini bir xil worker va cron bajaradi.
const sipRecordingQueue = createQueue<SipRecordingJob | SipMissedCallJob>(SIP_RECORDING_QUEUE)

export async function enqueueSipRecording(job: SipRecordingJob): Promise<void> {
  await sipRecordingQueue.add("store-sip-recording", job, { maxAttempts: MAX_ATTEMPTS })
}

/** Har chaqiruv shu qo'ng'iroqning avvalgi kutayotgan vazifasini almashtiradi. */
export async function scheduleSipMissedCall(
  job: Omit<SipMissedCallJob, "missedCallToken">,
  delayMs: number,
): Promise<void> {
  const key = missedCallKey(job.messageId)
  if ((await redis.get(key)) === MISSED_CALL_REPORTED) return

  const missedCallToken = randomUUID()
  await sipRecordingQueue.add("report-sip-missed-call", { ...job, missedCallToken }, { delay: delayMs, maxAttempts: MAX_ATTEMPTS })
  // Navbatdan keyin yoziladi: yozilmasa avvalgi vazifa kuchida qoladi va qo'ng'iroq yo'qolmaydi.
  await redis.set(key, missedCallToken, { ex: MISSED_CALL_KEY_TTL_SECONDS }).catch((error) => {
    logger.warn({ err: error, messageId: job.messageId }, "[sip] missed call marker not saved")
  })
}

async function reportSipMissedCall(job: SipMissedCallJob): Promise<void> {
  const key = missedCallKey(job.messageId)
  const current = await redis.get(key)
  // Keyingi operatorga o'tgan (uning o'z vazifasi bor) yoki allaqachon yuborilgan.
  if (current && current !== job.missedCallToken) return

  const stillMissed = await prisma.message.findFirst({
    where: { id: job.messageId, workspaceId: job.workspaceId, callType: "missed" },
    select: { id: true },
  })
  if (!stillMissed) return

  await emitEventOrThrow(job.event)
  await recordTimelineEvent(job.timeline)
  await redis.set(key, MISSED_CALL_REPORTED, { ex: MISSED_CALL_KEY_TTL_SECONDS }).catch((error) => {
    logger.warn({ err: error, messageId: job.messageId }, "[sip] missed call marker not saved")
  })
}

/** Yozuvni o'z storage'imizga ko'chiradi: shundan keyin u chatdagi qo'ng'iroq xabarida eshitiladi. */
export async function processSipRecordingJob(job: SipRecordingJob | SipMissedCallJob): Promise<void> {
  if ("missedCallToken" in job) return reportSipMissedCall(job)

  const { workspaceId, conversationId, messageId } = job
  // Bitta qo'ng'iroqning bir nechta eventi bitta havolani yuborishi mumkin.
  const pending = await prisma.message.findFirst({
    where: { id: messageId, workspaceId, mediaUrl: null },
    select: { id: true },
  })
  if (!pending) return

  const { buffer, contentType } = await downloadPublicRecording(job.recordingUrl)
  const key = `sip-recordings/${workspaceId}/${generateUnguessableStorageSegment()}.${recordingFileExtension(contentType)}`
  const mediaUrl = await uploadFile(buffer, key, contentType)

  await prisma.message.update({ where: { id: messageId }, data: { mediaUrl, mediaType: contentType } })
  await broadcastConversationUpdated(workspaceId, conversationId, { messageId, recordingReady: true })
}
