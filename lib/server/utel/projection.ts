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
import type { UtelWebhookEvent } from "./types"

/** call.* automation eventlari va timeline yozuvi har bir qo'ng'iroq uchun bir marta chiqariladi. */
const CALL_EVENT_ONCE_TTL_SECONDS = 7 * 24 * 60 * 60
/** Lead manbasi: slug — provider nomi. */
const CALL_LEAD_SOURCE_NAMES = { [Provider.utel]: "Utel", [Provider.sip]: "SIP" } as const

type CallProvider = keyof typeof CALL_LEAD_SOURCE_NAMES

interface UtelProjectionAccount {
  workspaceId: string
  channelAccountId: string
  defaultOwnerUserId: string | null
  /** Operatori aniqlanmagan kiruvchi qo'ng'iroq shu extension egasiga tushadi. */
  defaultExtension: string | null
}

const previousCallSelect = {
  answeredAt: true,
  recordingUrl: true,
  status: true,
  direction: true,
  conversationId: true,
  contactId: true,
  extension: true,
  ownerUserId: true,
} satisfies Prisma.CallSelect

type PreviousCall = Prisma.CallGetPayload<{ select: typeof previousCallSelect }>

interface PersistUtelCallInput {
  account: UtelProjectionAccount
  normalized: NormalizedUtelCall
  raw: Prisma.InputJsonValue
  /** Tarix sync'i: eski qo'ng'iroq faqat saqlanadi — o'qilmagan belgisi, mas'ul va eventlar o'zgarmaydi. */
  historical?: boolean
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
  if (direction === CallDirection.outgoing) return "call.outbound"
  return callStatus === "missed" ? "call.missed" : "call.inbound"
}

function withFinalCallStatus(
  normalized: NormalizedUtelCall,
  finalStatus: CallStatus,
): NormalizedUtelCall {
  if (finalStatus === normalized.status) return normalized
  // Status qayta hal qilingan bo'lsa (kechikkan event), xabar matnini ham shunga moslaymiz.
  return { ...normalized, status: finalStatus, ...describeUtelCallMessage(normalized.direction, finalStatus) }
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

function isTransferEvent(eventName: UtelWebhookEvent): boolean {
  return eventName.endsWith("_transferred")
}

/** Jiringlash vaqti suhbat davomiyligi emas: javobsiz qo'ng'iroqda davomiylik yo'q. */
function callTalkSeconds(normalized: NormalizedUtelCall): number | null {
  if (normalized.status !== CallStatus.answered && normalized.status !== CallStatus.ended) return null
  return normalized.conversationSeconds || normalized.durationSeconds || null
}

async function findExtensionOwner(workspaceId: string, extension: string | null): Promise<string | null> {
  if (!extension) return null
  const mapping = await prisma.utelExtensionMapping.findFirst({
    where: {
      workspaceId,
      extension,
      // Workspace'dan chiqarilgan xodimga qo'ng'iroq biriktirilmaydi.
      user: { memberships: { some: { workspaceId } } },
    },
    select: { userId: true },
  })
  return mapping?.userId ?? null
}

/**
 * Qo'ng'iroq operatori. Javob berilgandan keyin uni faqat yangi dial_answered (yoki operatori aniq
 * call_ended) almashtiradi: kechikkan jiringlash va tarixdagi navbat raqami javob berganni o'chirmaydi.
 */
async function resolveOperator(input: {
  account: UtelProjectionAccount
  normalized: NormalizedUtelCall
  previousCall: PreviousCall | null
}): Promise<{ extension: string | null; ownerUserId: string | null }> {
  const { account, normalized, previousCall } = input
  const { eventName, direction, ownerExtension: extension } = normalized
  const fallbackOwner = async () =>
    (direction === CallDirection.incoming
      ? await findExtensionOwner(account.workspaceId, account.defaultExtension)
      : null) ?? account.defaultOwnerUserId

  const mapped = await findExtensionOwner(account.workspaceId, extension)
  if (previousCall) {
    const settled = previousCall.status === CallStatus.answered || isTerminalCallStatus(previousCall.status)
    const namesOperator = eventName === "dial_answered" || (eventName === "call_ended" && mapped !== null)
    const keepsOperator =
      !extension ||
      isTransferEvent(eventName) ||
      (direction !== CallDirection.outgoing && settled && previousCall.extension !== null && !namesOperator)
    if (keepsOperator) {
      return {
        extension: previousCall.extension,
        ownerUserId:
          previousCall.ownerUserId ??
          (await findExtensionOwner(account.workspaceId, previousCall.extension)) ??
          (await fallbackOwner()),
      }
    }
  }

  // Boshqa operator javob bergan bo'lsa, avval jiringlagan telefon egasi mas'ul bo'lib qolmaydi.
  const lastRungOwner = eventName === "dial_answered" ? null : (previousCall?.ownerUserId ?? null)
  return { extension, ownerUserId: mapped ?? (await fallbackOwner()) ?? lastRungOwner }
}

async function findCallContact(input: {
  workspaceId: string
  provider: CallProvider
  candidates: string[]
  /** true: savatchadagi kontaktlar orasidan qidiradi */
  trashed?: boolean
}): Promise<string | null> {
  const contact = await prisma.contact.findFirst({
    where: {
      workspaceId: input.workspaceId,
      deletedAt: input.trashed ? { not: null } : null,
      OR: [
        { phone: { in: input.candidates } },
        {
          identities: {
            some: {
              provider: input.provider,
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

async function attachCallIdentity(input: {
  workspaceId: string
  provider: CallProvider
  contactId: string
  externalId: string
}): Promise<void> {
  try {
    await prisma.contactIdentity.upsert({
      where: {
        workspaceId_provider_externalId: {
          workspaceId: input.workspaceId,
          provider: input.provider,
          externalId: input.externalId,
        },
      },
      create: {
        workspaceId: input.workspaceId,
        contactId: input.contactId,
        provider: input.provider,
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
        provider: input.provider,
        OR: [{ externalId: input.externalId }, { phone: input.externalId }],
      },
      data: {
        contactId: input.contactId,
        phone: input.externalId,
      },
    })
  }
}

async function createCallContact(input: {
  workspaceId: string
  provider: CallProvider
  phone: string
  ownerUserId: string | null
}): Promise<string> {
  const leadSource = await ensureLeadSource(input.workspaceId, input.provider, CALL_LEAD_SOURCE_NAMES[input.provider])
  const created = await prisma.contact.create({
    data: {
      workspaceId: input.workspaceId,
      name: input.phone,
      phone: input.phone,
      ownerId: input.ownerUserId,
      leadSourceId: leadSource.id,
    },
    select: { id: true },
  })
  return created.id
}

/** Qo'ng'iroq qilgan mijozning kontakti; topilmasa yaratiladi (Utel, SIP va Sipuni uchun bitta qoida). */
export async function resolveOrCreateContact(input: {
  workspaceId: string
  provider: CallProvider
  customerNumber: string | null
  ownerUserId: string | null
  historical: boolean
  /** true: raqam mijozniki emas (masalan ichki 101) — topilmasa kontakt yaratilmaydi */
  lookupOnly?: boolean
  /** Chatga bog'langan kontakt: operator uni qo'lda tanlagan bo'lishi mumkin, qo'ng'iroq buni o'zgartirmasin. */
  linkedContact?: { id: string; deletedAt: Date | null } | null
}): Promise<string | null> {
  const { workspaceId, provider, linkedContact } = input
  if (linkedContact && !linkedContact.deletedAt) return linkedContact.id
  const candidates = phoneSearchCandidates(input.customerNumber)
  if (candidates.length === 0) return null
  const lookup = { workspaceId, provider, candidates }

  let contactId = await findCallContact(lookup)
  if (!contactId) {
    if (input.lookupOnly) return null
    // O'chirilgan kontaktning eski qo'ng'iroqlari uni qaytadan yaratmasin.
    if (input.historical && (await findCallContact({ ...lookup, trashed: true }))) return null

    try {
      contactId = await createCallContact({
        workspaceId,
        provider,
        phone: candidates[0],
        ownerUserId: input.ownerUserId,
      })
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) throw error
      contactId = await findCallContact(lookup)
      // Raqamni faol bo'lmagan kontakt band qilgan: qo'ng'iroq yo'qolmasin, kontaktsiz saqlanadi.
      if (!contactId) return null
    }
  }

  // Raqam identity'si savatchadagi kontaktda qolgan bo'lsa, shu yerda faol kontaktga o'tadi.
  await attachCallIdentity({
    workspaceId,
    provider,
    contactId,
    externalId: candidates[0],
  })
  return contactId
}

async function upsertConversation(input: {
  account: UtelProjectionAccount
  normalized: NormalizedUtelCall
  contactId: string | null
  /** Faqat qo'ng'iroqni haqiqatda olgan operator (jiringlagan telefon egasi emas). */
  assigneeUserId: string | null
  alreadyAssigned: boolean
  previousLastMessageAt: Date | null
  historical: boolean
}): Promise<string | null> {
  const externalChatId = input.normalized.customerNumber
  if (!externalChatId) return null

  const isLatest = !input.previousLastMessageAt || input.previousLastMessageAt < input.normalized.startedAt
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
      assignedUserId: input.assigneeUserId,
      lastMessageAt: input.normalized.startedAt,
    },
    update: {
      ...(isLatest ? { lastMessageAt: input.normalized.startedAt } : {}),
      ...(input.contactId ? { contactId: input.contactId } : {}),
      ...(input.assigneeUserId && !input.alreadyAssigned && !input.historical
        ? { assignedUserId: input.assigneeUserId }
        : {}),
    },
    select: { id: true },
  })
  return conversation.id
}

/** created: shu event xabarni birinchi bo'lib yozdi — bitta qo'ng'iroqning eventlari parallel kelishi mumkin. */
async function upsertCallMessage(input: {
  account: UtelProjectionAccount
  normalized: NormalizedUtelCall
  conversationId: string | null
  recordingUrl: string | null
}): Promise<{ id: string; created: boolean } | null> {
  if (!input.conversationId || !input.normalized.callId) return null
  const externalMessageId = `utel:${input.normalized.callId}`
  const mediaUrl = input.recordingUrl ?? null
  const mediaType = mediaUrl ? recordingMediaType(mediaUrl) : null
  const callDurationSeconds = callTalkSeconds(input.normalized)
  const unanswered =
    isTerminalCallStatus(input.normalized.status) && input.normalized.status !== CallStatus.ended
  const [created] = await prisma.message.createManyAndReturn({
    data: [
      {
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
    ],
    skipDuplicates: true,
    select: { id: true },
  })
  if (created) return { id: created.id, created: true }

  const message = await prisma.message.update({
    where: {
      workspaceId_conversationId_externalMessageId: {
        workspaceId: input.account.workspaceId,
        conversationId: input.conversationId,
        externalMessageId,
      },
    },
    data: {
      direction: messageDirection(input.normalized.direction),
      text: input.normalized.messageText,
      status: MessageStatus.sent,
      callType: input.normalized.messageCallType,
      // Kechikkan/oraliq event'lar (davomiylik 0) yakuniy davomiylikni o'chirib yubormasin.
      ...(callDurationSeconds || unanswered ? { callDurationSeconds } : {}),
      ...(mediaUrl ? { mediaUrl, mediaType } : {}),
    },
    select: { id: true },
  })
  return { id: message.id, created: false }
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
          callDurationSeconds: callTalkSeconds(input.normalized),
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
  const historical = input.historical ?? false

  const previousCall = await prisma.call.findUnique({
    where: { workspaceId_utelCallId: { workspaceId: input.account.workspaceId, utelCallId: callId } },
    select: previousCallSelect,
  })
  // Transfer event'ida faqat call id kelishi mumkin: mijoz, suhbat va yo'nalish saqlangan qo'ng'iroqdan olinadi.
  const knownCall =
    previousCall &&
    (isTransferEvent(input.normalized.eventName) ||
      (!input.normalized.customerNumber && input.normalized.direction !== CallDirection.internal))
      ? previousCall
      : null
  const normalized: NormalizedUtelCall = knownCall
    ? {
        ...input.normalized,
        direction: knownCall.direction,
        ...describeUtelCallMessage(knownCall.direction, input.normalized.status),
      }
    : input.normalized

  const finalEvent = isFinalUtelEvent(normalized.eventName)
  const operator = await resolveOperator({ account: input.account, normalized, previousCall })
  const ownerUserId = operator.ownerUserId
  const assigneeUserId =
    finalEvent || normalized.eventName === "dial_answered" || normalized.direction === CallDirection.outgoing
      ? ownerUserId
      : null
  const existingConversation =
    !knownCall && normalized.customerNumber
      ? await prisma.conversation.findUnique({
          where: {
            workspaceId_channelAccountId_externalChatId: {
              workspaceId: input.account.workspaceId,
              channelAccountId: input.account.channelAccountId,
              externalChatId: normalized.customerNumber,
            },
          },
          select: { lastMessageAt: true, assignedUserId: true, contact: { select: { id: true, deletedAt: true } } },
        })
      : null
  const contactId = knownCall
    ? knownCall.contactId
    : await resolveOrCreateContact({
        workspaceId: input.account.workspaceId,
        provider: Provider.utel,
        customerNumber: normalized.customerNumber,
        ownerUserId: assigneeUserId,
        historical,
        linkedContact: existingConversation?.contact,
      })
  if (contactId && assigneeUserId && !historical) {
    // Jiringlash paytida yaratilgan kontakt mas'ulsiz edi; endi uni qo'ng'iroqni olgan operator oladi.
    await prisma.contact.updateMany({
      where: {
        id: contactId,
        workspaceId: input.account.workspaceId,
        ownerId: null,
        leadSource: { slug: Provider.utel },
      },
      data: { ownerId: assigneeUserId },
    })
  }
  const conversationId = knownCall
    ? knownCall.conversationId
    : await upsertConversation({
        account: input.account,
        normalized,
        contactId,
        assigneeUserId,
        alreadyAssigned: Boolean(existingConversation?.assignedUserId),
        previousLastMessageAt: existingConversation?.lastMessageAt ?? null,
        historical,
      })

  const wasAnswered = Boolean(
    previousCall?.answeredAt ||
      previousCall?.status === CallStatus.answered ||
      normalized.answeredAt ||
      normalized.conversationSeconds > 0,
  )
  let eventStatus = normalized.status
  if (eventStatus === CallStatus.ended && previousCall && !wasAnswered) {
    eventStatus = CallStatus.missed
  } else if (
    (normalized.eventName === "call_ended" &&
      eventStatus === CallStatus.missed &&
      previousCall?.status === CallStatus.answered) ||
    (normalized.eventName === "call_saved" &&
      eventStatus === CallStatus.answered &&
      previousCall?.status === CallStatus.missed)
  ) {
    // call_ended'dagi `connected: false` — liniya uzilgani, o'tkazib yuborilgani emas;
    // Utel tarixi "javob berilgan" desa, avval noto'g'ri "missed" bo'lgan qo'ng'iroq ham tuzaladi.
    eventStatus = CallStatus.ended
  }
  // Status faqat oldinga siljiydi; kechikkan/tartibsiz event yakunlangan qo'ng'iroqni orqaga qaytarmaydi.
  const finalStatus = resolveUtelCallStatus({
    previousStatus: previousCall?.status ?? null,
    incomingStatus: eventStatus,
    eventName: normalized.eventName,
  })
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
      direction: normalized.direction,
      status: finalStatus,
      callerNumber: normalized.callerNumber,
      calledNumber: normalized.calledNumber,
      externalNumber: normalized.externalNumber,
      extension: operator.extension,
      ownerUserId,
      startedAt: normalized.startedAt,
      answeredAt: normalized.answeredAt,
      endedAt: normalized.endedAt,
      durationSeconds: normalized.durationSeconds,
      conversationSeconds: normalized.conversationSeconds,
      recordingUtelUrl: normalized.recordingUtelUrl,
      transferredFrom: normalized.transferredFrom,
      transferredTo: normalized.transferredTo,
      transferType: normalized.transferType,
      raw: input.raw,
    },
    update: {
      conversationId,
      contactId: contactId ?? undefined,
      status: finalStatus,
      ...(staleLiveEvent
        ? {}
        : {
            ...(knownCall
              ? {}
              : {
                  direction: normalized.direction,
                  callerNumber: normalized.callerNumber,
                  calledNumber: normalized.calledNumber,
                  externalNumber: normalized.externalNumber,
                }),
            extension: operator.extension,
            ownerUserId,
            raw: input.raw,
          }),
      answeredAt: normalized.answeredAt ?? undefined,
      endedAt: normalized.endedAt ?? undefined,
      // 0 qiymatli oraliq event'lar yakuniy davomiylik / transfer ma'lumotini o'chirmasin.
      durationSeconds: normalized.durationSeconds > 0 ? normalized.durationSeconds : undefined,
      conversationSeconds: normalized.conversationSeconds > 0 ? normalized.conversationSeconds : undefined,
      recordingUtelUrl: normalized.recordingUtelUrl ?? undefined,
      transferredFrom: normalized.transferredFrom ?? undefined,
      transferredTo: normalized.transferredTo ?? undefined,
      transferType: normalized.transferType ?? undefined,
    },
    select: { id: true, recordingUrl: true },
  })

  const finalNormalized = withFinalCallStatus({ ...normalized, extension: operator.extension }, finalStatus)
  const message = await upsertCallMessage({
    account: input.account,
    normalized: finalNormalized,
    conversationId,
    recordingUrl: call.recordingUrl ?? previousCall?.recordingUrl ?? null,
  })

  const messageId = message?.id ?? null

  if (historical) return { callId: call.id, conversationId, messageId }

  if (conversationId && message?.created && normalized.direction === CallDirection.incoming) {
    await prisma.conversation.update({
      where: { id: conversationId, workspaceId: input.account.workspaceId },
      data: { unreadCount: { increment: 1 }, archivedAt: null, deletedAt: null },
    })
  }

  emitProjectionEvents({
    account: input.account,
    normalized: finalNormalized,
    callId: call.id,
    conversationId,
    contactId,
    ownerUserId,
    messageId,
    messageAlreadyExists: !message?.created,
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
