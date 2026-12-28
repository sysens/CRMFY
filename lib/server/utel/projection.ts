import { Prisma } from "@prisma/client"

import { prisma } from "@/lib/server/db"
import { emitEvent, recordTimelineEvent } from "@/lib/server/events"
import { ensureLeadSource } from "@/lib/server/lead-sources"
import { logger } from "@/lib/server/logger"
import { broadcastConversationUpdated, broadcastRealtime } from "@/lib/server/realtime"
import { redis, withRedisOperationTimeout } from "@/lib/server/redis"
import { invalidateConversationsCache } from "@/lib/server/cache/workspace-cache"
import { CallDirection, CallStatus, Direction, MessageStatus, Provider, TimelineEntityType } from "@/lib/shared/prisma-enums"

import { isFinalUtelEvent, isTerminalCallStatus, resolveUtelCallStatus } from "./call-status"
import { describeUtelCallMessage, phoneSearchCandidates, type NormalizedUtelCall } from "./payload"

/** call.* automation eventlari va timeline yozuvi har bir qo'ng'iroq uchun bir marta chiqariladi. */
const CALL_EVENT_ONCE_TTL_SECONDS = 7 * 24 * 60 * 60

interface UtelProjectionAccount {
  workspaceId: string
  channelAccountId: string
  defaultOwnerUserId: string | null
}

interface PersistUtelCallInput {
  account: UtelProjectionAccount
  normalized: NormalizedUtelCall
  raw: Prisma.InputJsonValue
}

export interface PersistUtelCallResult {
  callId: string
  conversationId: string | null
  messageId: string | null
}

export function toInputJson(value: object): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue
}

function messageDirection(direction: CallDirection): Direction {
  return direction === CallDirection.outgoing ? Direction.out : Direction.in
}

function recordingMediaType(recordingUrl: string): string {
  const path = recordingUrl.split(/[?#]/, 1)[0]?.toLowerCase() ?? ""
  if (path.endsWith(".mp3")) return "audio/mpeg"
  if (path.endsWith(".ogg")) return "audio/ogg"
  if (path.endsWith(".m4a")) return "audio/mp4"
  if (path.endsWith(".aac")) return "audio/aac"
  if (path.endsWith(".flac")) return "audio/flac"
  return "audio/wav"
}

function callEventName(direction: CallDirection, callStatus: string): string {
  if (callStatus === "missed") return "call.missed"
  return direction === CallDirection.outgoing ? "call.outbound" : "call.inbound"
}

function withFinalCallStatus(
  normalized: NormalizedUtelCall,
  finalStatus: CallStatus,
): NormalizedUtelCall {
  if (finalStatus === normalized.status) return normalized
  if (finalStatus !== CallStatus.missed) {
    // Status qayta hal qilingan bo'lsa (kechikkan event), xabar matnini ham shunga moslaymiz.
    return { ...normalized, status: finalStatus, ...describeUtelCallMessage(normalized.direction, finalStatus) }
  }
  return {
    ...normalized,
    status: finalStatus,
    messageCallType: "missed",
    messageText: "O'tkazib yuborilgan qo'ng'iroq",
  }
}

/**
 * Atomically claims a once-per-call side effect (Redis SET NX + TTL).
 * Redis ishlamasa fail-open: DB'dagi yakuniy-status o'tishi tekshiruvi asosiy himoya bo'lib qoladi.
 */
async function claimCallEventOnce(input: {
  workspaceId: string
  callId: string
  eventType: string
}): Promise<boolean> {
  const key = `utel:call-event-once:${input.workspaceId}:${input.callId}:${input.eventType}`
  try {
    const result = await withRedisOperationTimeout(
      redis.set(key, "1", { ex: CALL_EVENT_ONCE_TTL_SECONDS, nx: true }),
      "utel_call_event_once",
    )
    return result === "OK"
  } catch (error) {
    logger.warn({ err: error, ...input }, "[utel] call event dedupe unavailable; emitting without Redis guard")
    return true
  }
}

async function resolveOwnerUserId(input: {
  workspaceId: string
  extension: string | null
  fallbackUserId: string | null
}): Promise<string | null> {
  if (!input.extension) return input.fallbackUserId
  const mapping = await prisma.utelExtensionMapping.findFirst({
    where: {
      workspaceId: input.workspaceId,
      extension: input.extension,
      userId: { not: null },
    },
    select: { userId: true },
  })
  return mapping?.userId ?? input.fallbackUserId
}

async function findUtelContact(input: {
  workspaceId: string
  candidates: string[]
}): Promise<string | null> {
  const contact = await prisma.contact.findFirst({
    where: {
      workspaceId: input.workspaceId,
      deletedAt: null,
      OR: [
        { phone: { in: input.candidates } },
        {
          identities: {
            some: {
              provider: Provider.utel,
              OR: [{ externalId: { in: input.candidates } }, { phone: { in: input.candidates } }],
            },
          },
        },
      ],
    },
    select: { id: true },
  })
  return contact?.id ?? null
}

async function attachUtelIdentity(input: {
  workspaceId: string
  contactId: string
  externalId: string
}): Promise<void> {
  try {
    await prisma.contactIdentity.upsert({
      where: {
        workspaceId_provider_externalId: {
          workspaceId: input.workspaceId,
          provider: Provider.utel,
          externalId: input.externalId,
        },
      },
      create: {
        workspaceId: input.workspaceId,
        contactId: input.contactId,
        provider: Provider.utel,
        externalId: input.externalId,
        phone: input.externalId,
      },
      update: {
        contactId: input.contactId,
        phone: input.externalId,
      },
    })
    return
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) throw error
    await prisma.contactIdentity.updateMany({
      where: {
        workspaceId: input.workspaceId,
        provider: Provider.utel,
        OR: [{ externalId: input.externalId }, { phone: input.externalId }],
      },
      data: {
        contactId: input.contactId,
        phone: input.externalId,
      },
    })
  }
}

async function createUtelContact(input: {
  workspaceId: string
  phone: string
  ownerUserId: string | null
}): Promise<string> {
  const leadSource = await ensureLeadSource(input.workspaceId, "utel", "Utel")
  const created = await prisma.contact.create({
    data: {
      workspaceId: input.workspaceId,
      name: input.phone,
      phone: input.phone,
      ownerId: input.ownerUserId,
      leadSourceId: leadSource.id,
      identities: {
        create: {
          workspace: { connect: { id: input.workspaceId } },
          provider: Provider.utel,
          externalId: input.phone,
          phone: input.phone,
        },
      },
    },
    select: { id: true },
  })
  return created.id
}

async function resolveOrCreateContact(input: {
  workspaceId: string
  customerNumber: string | null
  ownerUserId: string | null
}): Promise<string | null> {
  const candidates = phoneSearchCandidates(input.customerNumber)
  if (candidates.length === 0) return null

  const existingContactId = await findUtelContact({ workspaceId: input.workspaceId, candidates })
  if (existingContactId) {
    await attachUtelIdentity({
      workspaceId: input.workspaceId,
      contactId: existingContactId,
      externalId: candidates[0],
    })
    return existingContactId
  }

  try {
    return await createUtelContact({
      workspaceId: input.workspaceId,
      phone: candidates[0],
      ownerUserId: input.ownerUserId,
    })
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) throw error
    const racedContactId = await findUtelContact({ workspaceId: input.workspaceId, candidates })
    if (!racedContactId) throw error
    await attachUtelIdentity({
      workspaceId: input.workspaceId,
      contactId: racedContactId,
      externalId: candidates[0],
    })
    return racedContactId
  }
}

async function upsertConversation(input: {
  account: UtelProjectionAccount
  normalized: NormalizedUtelCall
  contactId: string | null
  ownerUserId: string | null
  messageAlreadyExists: boolean
}): Promise<string | null> {
  const externalChatId = input.normalized.customerNumber
  if (!externalChatId) return null

  const isIncoming = input.normalized.direction === CallDirection.incoming
  const conversation = await prisma.conversation.upsert({
    where: {
      workspaceId_channelAccountId_externalChatId: {
        workspaceId: input.account.workspaceId,
        channelAccountId: input.account.channelAccountId,
        externalChatId,
      },
    },
    create: {
      workspaceId: input.account.workspaceId,
      channelAccountId: input.account.channelAccountId,
      externalChatId,
      contactId: input.contactId,
      assignedUserId: input.ownerUserId,
      lastMessageAt: input.normalized.startedAt,
      unreadCount: isIncoming ? 1 : 0,
    },
    update: {
      lastMessageAt: input.normalized.startedAt,
      ...(input.contactId ? { contactId: input.contactId } : {}),
      ...(input.ownerUserId ? { assignedUserId: input.ownerUserId } : {}),
      ...(!input.messageAlreadyExists && isIncoming ? { unreadCount: { increment: 1 } } : {}),
    },
    select: { id: true },
  })
  return conversation.id
}

async function existingMessageId(input: {
  workspaceId: string
  conversationId: string | null
  callId: string
}): Promise<string | null> {
  if (!input.conversationId) return null
  const existing = await prisma.message.findUnique({
    where: {
      workspaceId_conversationId_externalMessageId: {
        workspaceId: input.workspaceId,
        conversationId: input.conversationId,
        externalMessageId: `utel:${input.callId}`,
      },
    },
    select: { id: true },
  })
  return existing?.id ?? null
}

async function upsertCallMessage(input: {
  account: UtelProjectionAccount
  normalized: NormalizedUtelCall
  conversationId: string | null
  recordingUrl: string | null
}): Promise<string | null> {
  if (!input.conversationId || !input.normalized.callId) return null
  const externalMessageId = `utel:${input.normalized.callId}`
  const mediaUrl = input.recordingUrl ?? null
  const mediaType = mediaUrl ? recordingMediaType(mediaUrl) : null
  const callDurationSeconds = input.normalized.conversationSeconds || input.normalized.durationSeconds || null
  const message = await prisma.message.upsert({
    where: {
      workspaceId_conversationId_externalMessageId: {
        workspaceId: input.account.workspaceId,
        conversationId: input.conversationId,
        externalMessageId,
      },
    },
    create: {
      workspaceId: input.account.workspaceId,
      conversationId: input.conversationId,
      direction: messageDirection(input.normalized.direction),
      externalMessageId,
      text: input.normalized.messageText,
      status: MessageStatus.sent,
      callType: input.normalized.messageCallType,
      callDurationSeconds,
      mediaUrl,
      mediaType,
      createdAt: input.normalized.startedAt,
    },
    update: {
      direction: messageDirection(input.normalized.direction),
      text: input.normalized.messageText,
      status: MessageStatus.sent,
      callType: input.normalized.messageCallType,
      // Kechikkan/oraliq event'lar (davomiylik 0) yakuniy davomiylikni o'chirib yubormasin.
      ...(callDurationSeconds ? { callDurationSeconds } : {}),
      ...(mediaUrl ? { mediaUrl, mediaType } : {}),
    },
    select: { id: true },
  })
  return message.id
}

function emitProjectionEvents(input: {
  account: UtelProjectionAccount
  normalized: NormalizedUtelCall
  callId: string
  conversationId: string | null
  contactId: string | null
  ownerUserId: string | null
  messageId: string | null
  messageAlreadyExists: boolean
  /** True only when this event finalized the call (see persistUtelCallProjection). */
  emitCallOutcome: boolean
}) {
  if (input.conversationId && input.messageId) {
    if (input.messageAlreadyExists) {
      const conversationPayload = {
        conversationId: input.conversationId,
        lastMessageId: input.messageId,
        callId: input.callId,
      }
      // realtime.ts eligible foydalanuvchilarga (owner ham) o'zi tarqatadi — trace id bilan dedupe qilinadi
      void broadcastConversationUpdated(input.account.workspaceId, input.conversationId, conversationPayload)
    } else {
      const messagePayload = {
        conversationId: input.conversationId,
        messageId: input.messageId,
        message: {
          id: input.messageId,
          text: input.normalized.messageText,
          direction: messageDirection(input.normalized.direction),
          callType: input.normalized.messageCallType,
          callDurationSeconds:
            input.normalized.conversationSeconds || input.normalized.durationSeconds || null,
          createdAt: input.normalized.startedAt.toISOString(),
        },
        sourceTs: input.normalized.startedAt.getTime(),
      }
      void broadcastRealtime(input.account.workspaceId, {
        type: "message.received",
        payload: messagePayload,
      })
    }
    void invalidateConversationsCache(input.account.workspaceId)
  }

  // call.* automation event va kontakt timeline yozuvi: har bir webhook'da emas,
  // qo'ng'iroq yakunlanganda bir marta (Redis SET NX bilan atomik).
  if (input.emitCallOutcome) {
    void emitCallOutcomeOnce(input)
  }
}

async function emitCallOutcomeOnce(input: {
  account: UtelProjectionAccount
  normalized: NormalizedUtelCall
  callId: string
  conversationId: string | null
  contactId: string | null
  messageId: string | null
}): Promise<void> {
  const workspaceId = input.account.workspaceId
  try {
    if (input.conversationId && input.messageId) {
      const eventName = callEventName(input.normalized.direction, input.normalized.status)
      if (await claimCallEventOnce({ workspaceId, callId: input.callId, eventType: eventName })) {
        await emitEvent({
          name: eventName,
          workspaceId,
          entityType: TimelineEntityType.conversation,
          entityId: input.conversationId,
          payload: {
            callId: input.callId,
            messageId: input.messageId,
            status: input.normalized.status,
          },
        })
      }
    }

    if (input.contactId) {
      if (await claimCallEventOnce({ workspaceId, callId: input.callId, eventType: "utel_call" })) {
        await recordTimelineEvent({
          workspaceId,
          entityType: TimelineEntityType.contact,
          entityId: input.contactId,
          type: "utel_call",
          payload: {
            callId: input.callId,
            direction: input.normalized.direction,
            status: input.normalized.status,
            extension: input.normalized.extension,
          },
        })
      }
    }
  } catch (error) {
    logger.error({ err: error, workspaceId, callId: input.callId }, "[utel] call outcome event emission failed")
  }
}

export async function persistUtelCallProjection(input: PersistUtelCallInput): Promise<PersistUtelCallResult> {
  const callId = input.normalized.callId
  if (!callId) {
    throw new Error("UTEL call id missing")
  }

  const ownerUserId = await resolveOwnerUserId({
    workspaceId: input.account.workspaceId,
    extension: input.normalized.ownerExtension,
    fallbackUserId: input.account.defaultOwnerUserId,
  })
  const contactId = await resolveOrCreateContact({
    workspaceId: input.account.workspaceId,
    customerNumber: input.normalized.customerNumber,
    ownerUserId,
  })
  const previousCall = await prisma.call.findUnique({
    where: { workspaceId_utelCallId: { workspaceId: input.account.workspaceId, utelCallId: callId } },
    select: { answeredAt: true, recordingUrl: true, status: true },
  })
  const preliminaryConversationId = input.normalized.customerNumber
    ? await prisma.conversation
        .findUnique({
          where: {
            workspaceId_channelAccountId_externalChatId: {
              workspaceId: input.account.workspaceId,
              channelAccountId: input.account.channelAccountId,
              externalChatId: input.normalized.customerNumber,
            },
          },
          select: { id: true },
        })
        .then((conversation) => conversation?.id ?? null)
    : null
  const existingMessage = await existingMessageId({
    workspaceId: input.account.workspaceId,
    conversationId: preliminaryConversationId,
    callId,
  })
  const conversationId = await upsertConversation({
    account: input.account,
    normalized: input.normalized,
    contactId,
    ownerUserId,
    messageAlreadyExists: Boolean(existingMessage),
  })

  const wasAnswered = Boolean(
    previousCall?.answeredAt ||
      previousCall?.status === CallStatus.answered ||
      input.normalized.answeredAt ||
      input.normalized.conversationSeconds > 0,
  )
  const eventStatus =
    input.normalized.status === CallStatus.ended && previousCall && !wasAnswered
      ? CallStatus.missed
      : input.normalized.status
  // Status faqat oldinga siljiydi; kechikkan/tartibsiz event yakunlangan qo'ng'iroqni orqaga qaytarmaydi.
  const finalStatus = resolveUtelCallStatus({
    previousStatus: previousCall?.status ?? null,
    incomingStatus: eventStatus,
    eventName: input.normalized.eventName,
  })
  const finalEvent = isFinalUtelEvent(input.normalized.eventName)
  const previouslyFinalized = isTerminalCallStatus(previousCall?.status)
  // Yakunlangan qo'ng'iroqqa kelgan kechikkan jonli event: identifikatsiya maydonlarini qayta yozmaymiz.
  const staleLiveEvent = previouslyFinalized && !finalEvent

  const call = await prisma.call.upsert({
    where: { workspaceId_utelCallId: { workspaceId: input.account.workspaceId, utelCallId: callId } },
    create: {
      workspaceId: input.account.workspaceId,
      channelAccountId: input.account.channelAccountId,
      conversationId,
      contactId,
      utelCallId: callId,
      direction: input.normalized.direction,
      status: finalStatus,
      callerNumber: input.normalized.callerNumber,
      calledNumber: input.normalized.calledNumber,
      externalNumber: input.normalized.externalNumber,
      extension: input.normalized.extension,
      ownerUserId,
      startedAt: input.normalized.startedAt,
      answeredAt: input.normalized.answeredAt,
      endedAt: input.normalized.endedAt,
      durationSeconds: input.normalized.durationSeconds,
      conversationSeconds: input.normalized.conversationSeconds,
      recordingUtelUrl: input.normalized.recordingUtelUrl,
      transferredFrom: input.normalized.transferredFrom,
      transferredTo: input.normalized.transferredTo,
      transferType: input.normalized.transferType,
      raw: input.raw,
    },
    update: {
      conversationId,
      contactId,
      status: finalStatus,
      ...(staleLiveEvent
        ? {}
        : {
            direction: input.normalized.direction,
            callerNumber: input.normalized.callerNumber,
            calledNumber: input.normalized.calledNumber,
            externalNumber: input.normalized.externalNumber,
            extension: input.normalized.extension,
            ownerUserId,
            raw: input.raw,
          }),
      answeredAt: input.normalized.answeredAt ?? undefined,
      endedAt: input.normalized.endedAt ?? undefined,
      // 0 qiymatli oraliq event'lar yakuniy davomiylik / transfer ma'lumotini o'chirmasin.
      durationSeconds: input.normalized.durationSeconds > 0 ? input.normalized.durationSeconds : undefined,
      conversationSeconds:
        input.normalized.conversationSeconds > 0 ? input.normalized.conversationSeconds : undefined,
      recordingUtelUrl: input.normalized.recordingUtelUrl ?? undefined,
      transferredFrom: input.normalized.transferredFrom ?? undefined,
      transferredTo: input.normalized.transferredTo ?? undefined,
      transferType: input.normalized.transferType ?? undefined,
    },
    select: { id: true, recordingUrl: true },
  })

  const finalNormalized = withFinalCallStatus(input.normalized, finalStatus)
  const messageId = await upsertCallMessage({
    account: input.account,
    normalized: finalNormalized,
    conversationId,
    recordingUrl: call.recordingUrl ?? previousCall?.recordingUrl ?? null,
  })

  emitProjectionEvents({
    account: input.account,
    normalized: finalNormalized,
    callId: call.id,
    conversationId,
    contactId,
    ownerUserId,
    messageId,
    messageAlreadyExists: Boolean(existingMessage),
    // Outcome faqat qo'ng'iroqni yakunlagan event'da (call_ended / call_saved) va
    // qo'ng'iroq avval yakunlanmagan bo'lsa chiqariladi; Redis NX takroriy/parallel holatlarni to'sadi.
    emitCallOutcome: finalEvent && !previouslyFinalized,
  })

  return { callId: call.id, conversationId, messageId }
}

export async function updateUtelRecordingProjection(input: {
  workspaceId: string
  callId: string
  recordingUrl: string
  mediaType?: string
}): Promise<void> {
  const call = await prisma.call.findUnique({
    where: { id: input.callId },
    select: { workspaceId: true, conversationId: true, utelCallId: true },
  })
  if (!call?.conversationId || call.workspaceId !== input.workspaceId) return

  const message = await prisma.message.update({
    where: {
      workspaceId_conversationId_externalMessageId: {
        workspaceId: input.workspaceId,
        conversationId: call.conversationId,
        externalMessageId: `utel:${call.utelCallId}`,
      },
    },
    data: {
      mediaUrl: input.recordingUrl,
      mediaType: input.mediaType ?? recordingMediaType(input.recordingUrl),
    },
    select: { id: true },
  })

  void broadcastConversationUpdated(input.workspaceId, call.conversationId, {
    messageId: message.id,
    recordingReady: true,
  })
  void invalidateConversationsCache(input.workspaceId)
}
