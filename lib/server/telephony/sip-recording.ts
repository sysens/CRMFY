import { prisma } from "@/lib/server/db"
import { createQueue } from "@/lib/server/queue"
import { broadcastConversationUpdated } from "@/lib/server/realtime"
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

const sipRecordingQueue = createQueue<SipRecordingJob>(SIP_RECORDING_QUEUE)

export async function enqueueSipRecording(job: SipRecordingJob): Promise<void> {
  await sipRecordingQueue.add("store-sip-recording", job, { maxAttempts: MAX_ATTEMPTS })
}

/** Yozuvni o'z storage'imizga ko'chiradi: shundan keyin u chatdagi qo'ng'iroq xabarida eshitiladi. */
export async function processSipRecordingJob(job: SipRecordingJob): Promise<void> {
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
