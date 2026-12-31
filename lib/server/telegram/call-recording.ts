import { prisma } from "@/lib/server/db"
import { broadcastConversationUpdated } from "@/lib/server/realtime"
import { generateUnguessableStorageSegment, uploadFile } from "@/lib/server/storage"
import { Direction } from "@/lib/shared/prisma-enums"

export const CALL_RECORDING_TYPE = "audio/ogg"
const CALL_MESSAGE_ATTEMPTS = 10
const CALL_MESSAGE_RETRY_MS = 1_000

/**
 * Telegram qo'ng'iroq haqidagi xabarni u tugagan paytda yaratadi, akkauntda esa bir vaqtda bitta qo'ng'iroq
 * bo'ladi: javob berilganidan keyingi birinchi xabar shu qo'ng'iroqniki. U yozuvdan keyinroq yetib kelishi mumkin.
 */
async function findCallMessage(workspaceId: string, conversationId: string, answeredAt: number) {
  for (let attempt = 1; ; attempt += 1) {
    const message = await prisma.message.findFirst({
      where: {
        workspaceId,
        conversationId,
        direction: Direction.out,
        callType: "outgoing",
        createdAt: { gte: new Date(answeredAt * 1000) },
      },
      orderBy: { createdAt: "asc" },
      select: { id: true, mediaUrl: true },
    })
    if (message || attempt === CALL_MESSAGE_ATTEMPTS) return message
    await new Promise((resolve) => setTimeout(resolve, CALL_MESSAGE_RETRY_MS))
  }
}

/** Yozuvni chatdagi qo'ng'iroq xabariga biriktiradi; xabar hali kelmagan bo'lsa `false`. */
export async function attachCallRecording(input: {
  workspaceId: string
  conversationId: string
  /** Mijoz ko'targan vaqt: Telegram soati bo'yicha, Unix sekundlarda */
  answeredAt: number
  recording: Buffer
}): Promise<boolean> {
  const { workspaceId, conversationId } = input
  const message = await findCallMessage(workspaceId, conversationId, input.answeredAt)
  if (!message) return false
  // Javobi brauzerga yetib bormagan yuklash qayta yuborilgan
  if (message.mediaUrl) return true

  const key = `telegram-recordings/${workspaceId}/${generateUnguessableStorageSegment()}.ogg`
  const mediaUrl = await uploadFile(input.recording, key, CALL_RECORDING_TYPE)
  await prisma.message.update({ where: { id: message.id }, data: { mediaUrl, mediaType: CALL_RECORDING_TYPE } })
  await broadcastConversationUpdated(workspaceId, conversationId, { messageId: message.id, recordingReady: true })
  return true
}
