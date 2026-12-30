import { CallDirection, CallStatus } from "@/lib/shared/prisma-enums"
import type {
  UtelCallContext,
  UtelCallHistoryRecord,
  UtelChannelContext,
  UtelWebhookData,
  UtelWebhookEvent,
  UtelWebhookPayload,
} from "./types"

export type UtelMessageCallType = "incoming" | "outgoing" | "missed" | "declined" | "canceled"

export interface NormalizedUtelCall {
  eventName: UtelWebhookEvent
  callId: string | null
  domain: string | null
  direction: CallDirection
  status: CallStatus
  callerNumber: string
  calledNumber: string
  externalNumber: string | null
  customerNumber: string | null
  extension: string | null
  ownerExtension: string | null
  startedAt: Date
  answeredAt: Date | null
  endedAt: Date | null
  durationSeconds: number
  conversationSeconds: number
  recordingUtelUrl: string | null
  transferredFrom: string | null
  transferredTo: string | null
  transferType: string | null
  messageText: string
  messageCallType: UtelMessageCallType
}

function stringValue(value: string | number | boolean | null | undefined): string | null {
  if (value === null || value === undefined) return null
  const text = String(value).trim()
  return text.length > 0 ? text : null
}

function numberValue(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null
  if (typeof value === "number") return Number.isFinite(value) ? value : null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function positiveInt(value: string | number | null | undefined): number {
  const parsed = numberValue(value)
  return parsed !== null && parsed > 0 ? Math.round(parsed) : 0
}

function parseDate(value: string | number | null | undefined): Date | null {
  if (value === null || value === undefined) return null
  if (typeof value === "number") {
    const timestamp = value > 1_000_000_000_000 ? value : value * 1000
    const date = new Date(timestamp)
    return Number.isNaN(date.getTime()) ? null : date
  }

  const trimmed = value.trim()
  if (!trimmed) return null
  const numeric = Number(trimmed)
  if (Number.isFinite(numeric) && /^\d+$/.test(trimmed)) {
    return parseDate(numeric)
  }

  // Utel vaqtni mintaqasiz, Toshkent vaqti bilan yuboradi (server UTC'da ishlasa ham 5 soatga surilmasin).
  const normalized = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(trimmed)
    ? `${trimmed.replace(" ", "T")}+05:00`
    : trimmed
  const date = new Date(normalized)
  return Number.isNaN(date.getTime()) ? null : date
}

function isShortExtension(value: string | null): boolean {
  return Boolean(value && /^\d{1,5}$/.test(value))
}

function pickFirst(...values: Array<string | number | boolean | null | undefined>): string | null {
  for (const value of values) {
    const text = stringValue(value)
    if (text) return text
  }
  return null
}

function channelCallerNumber(channel?: UtelChannelContext | null): string | null {
  return pickFirst(channel?.caller?.number, channel?.dialplan?.exten, channel?.exten)
}

export function normalizeUtelDomain(value: string | null | undefined): string | null {
  const raw = stringValue(value)
  if (!raw) return null
  const withoutProtocol = raw.replace(/^https?:\/\//i, "")
  const host = withoutProtocol.split(/[/?#]/, 1)[0]?.replace(/\/+$/, "").toLowerCase() ?? ""
  const withoutApi = host.startsWith("api.") ? host.slice(4) : host
  return withoutApi || null
}

export function normalizePhoneNumber(value: string | number | null | undefined): string | null {
  const raw = stringValue(value)
  if (!raw) return null
  const hasPlus = raw.startsWith("+")
  const digits = raw.replace(/\D/g, "")
  if (!digits) return null
  return hasPlus ? `+${digits}` : digits
}

const UZ_COUNTRY_CODE = "998"
const UZ_NATIONAL_NUMBER_LENGTH = 9

/**
 * Utel — O'zbekiston PBX. Softphone chiquvchi qo'ng'iroqlarda 998 prefiksini olib tashlab
 * teradi (9 xonali milliy raqam), kiruvchi qo'ng'iroqlar esa 998XXXXXXXXX ko'rinishida keladi.
 * Mijoz raqamini bitta kanonik ko'rinishga (998XXXXXXXXX) keltiramiz, aks holda bitta mijoz
 * uchun ikki xil suhbat/kontakt paydo bo'ladi.
 */
export function canonicalUtelCustomerNumber(value: string | null): string | null {
  if (!value) return null
  if (/^\d+$/.test(value) && value.length === UZ_NATIONAL_NUMBER_LENGTH) {
    return `${UZ_COUNTRY_CODE}${value}`
  }
  return value
}

export function phoneSearchCandidates(value: string | null): string[] {
  if (!value) return []
  const normalized = normalizePhoneNumber(value)
  if (!normalized) return []
  const digits = normalized.replace(/\D/g, "")
  const candidates = new Set<string>([normalized, digits])
  if (digits.length >= 9) {
    candidates.add(digits.slice(-9))
    // Davlat kodi aniqlanmay "+901112233" bo'lib saqlangan eski kontaktlar.
    candidates.add(`+${digits.slice(-9)}`)
  }
  if (/^90\d{10}$/.test(digits)) {
    // Turkiya raqamining milliy qismi 10 xonali.
    candidates.add(digits.slice(-10))
    candidates.add(`+${digits.slice(-10)}`)
  }
  if (digits.length > UZ_NATIONAL_NUMBER_LENGTH) {
    candidates.add(`+${digits}`)
  }
  if (digits.length === UZ_NATIONAL_NUMBER_LENGTH) {
    // 9 xonali milliy raqam: 998 bilan saqlangan kontaktlarni ham topamiz.
    candidates.add(`${UZ_COUNTRY_CODE}${digits}`)
    candidates.add(`+${UZ_COUNTRY_CODE}${digits}`)
  }
  return [...candidates].filter((candidate) => candidate.length > 0)
}

function historyDirection(history: UtelCallHistoryRecord | null): CallDirection | null {
  const typeNumber = history?.type?.number
  const typeName = history?.type?.name?.toLowerCase()
  if (typeNumber === 1 || typeName?.includes("incoming")) return CallDirection.incoming
  if (typeNumber === 2 || typeName?.includes("outgoing")) return CallDirection.outgoing
  if (typeNumber === 3 || typeName?.includes("internal")) return CallDirection.internal
  return null
}

function inferDirection(input: {
  history: UtelCallHistoryRecord | null
  call?: UtelCallContext | null
  src: string | null
  dst: string | null
}): CallDirection {
  const fromHistory = historyDirection(input.history)
  if (fromHistory) return fromHistory

  const cdrType = input.call?.cdr?.type
  if (typeof cdrType === "object" && cdrType !== null) {
    const fromCdr = historyDirection({
      id: 0,
      call_id: "",
      date_time: "",
      src: "",
      dst: "",
      external_number: null,
      duration: 0,
      conversation: 0,
      recorded_file_url: null,
      type: cdrType,
      status: { number: 0, name: "" },
    })
    if (fromCdr) return fromCdr
  }
  const cdrTypeText = typeof cdrType === "object" && cdrType !== null ? null : stringValue(cdrType)
  // "internal" ham "in"ni o'z ichiga oladi, shuning uchun birinchi tekshiriladi.
  if (cdrTypeText?.toLowerCase().includes("internal")) return CallDirection.internal
  if (cdrTypeText?.toLowerCase().includes("out")) return CallDirection.outgoing
  if (cdrTypeText?.toLowerCase().includes("in")) return CallDirection.incoming

  if (isShortExtension(input.src) && !isShortExtension(input.dst)) return CallDirection.outgoing
  if (isShortExtension(input.dst) && !isShortExtension(input.src)) return CallDirection.incoming
  if (isShortExtension(input.src) && isShortExtension(input.dst)) return CallDirection.internal
  return CallDirection.incoming
}

function statusFromHistory(history: UtelCallHistoryRecord | null): CallStatus | null {
  const statusNumber = history?.status?.number
  if (statusNumber === 1) return CallStatus.answered
  if (statusNumber === 2) return CallStatus.missed

  // "Not answered" ham "answer"ni o'z ichiga oladi, shuning uchun inkor birinchi tekshiriladi.
  const statusName = history?.status?.name?.trim().toLowerCase() ?? ""
  if (/\bnot\b|(not?\s*|un)answer|miss/.test(statusName)) return CallStatus.missed
  if (statusName.includes("answer")) return CallStatus.answered
  return null
}

function inferStatus(eventName: UtelWebhookEvent, data: UtelWebhookData, history: UtelCallHistoryRecord | null): CallStatus {
  const fromHistory = statusFromHistory(history)
  if (fromHistory) return fromHistory

  if (eventName === "call_saved" || eventName === "call_ended" || eventName === "dial_ended") {
    // Yakunda `connected: false` gaplashilgan qo'ng'iroqda ham keladi — gaplashish vaqti hal qiladi.
    if (data.call?.connected === false && positiveInt(data.call.cdr?.conversation) === 0) return CallStatus.missed
    return CallStatus.ended
  }
  if (eventName === "dial_answered") return CallStatus.answered
  return CallStatus.ringing
}

function callIdFromData(data: UtelWebhookData): string | null {
  const history = data.name === "call_saved" ? data.call_history ?? null : null
  if (history?.call_id) return history.call_id
  return pickFirst(
    data.call?.id,
    data.call?.uuid,
    data.call?.cdr?.id,
    data.name === "call_attended_transferred" ? data.call_first?.id : null,
    data.name === "call_attended_transferred" ? data.call_second?.id : null,
  )
}

function ownerExtensionFromData(input: {
  history: UtelCallHistoryRecord | null
  call?: UtelCallContext | null
  data: UtelWebhookData
  direction: CallDirection
  src: string | null
  dst: string | null
}): string | null {
  // Chiquvchi qo'ng'iroqda operator — teruvchi tomon; destChannel/exten/last_answered mijoz raqamini saqlaydi.
  const candidates =
    input.direction === CallDirection.outgoing
      ? [input.src, input.call?.src, channelCallerNumber(input.data.channel)]
      : [
          input.history ? input.dst : null,
          input.call?.cdr?.last_answered,
          channelCallerNumber(input.data.destChannel),
          input.call?.exten,
          input.call?.extension,
          input.dst,
        ]
  return candidates.map((value) => stringValue(value)).find(isShortExtension) ?? null
}

function transferFields(data: UtelWebhookData): {
  transferredFrom: string | null
  transferredTo: string | null
  transferType: string | null
} {
  if (data.name === "call_blind_transferred") {
    return {
      transferredFrom: channelCallerNumber(data.transferee),
      transferredTo: stringValue(data.to),
      transferType: "blind",
    }
  }
  if (data.name === "call_attended_transferred") {
    return {
      transferredFrom: pickFirst(
        data.call_first?.exten,
        data.call_first?.extension,
        data.call_first?.cdr?.last_answered,
        channelCallerNumber(data.transferee),
      ),
      transferredTo: pickFirst(
        data.call_second?.exten,
        data.call_second?.extension,
        data.call_second?.cdr?.last_answered,
        channelCallerNumber(data.target),
      ),
      transferType: "attended",
    }
  }
  if (data.name === "call_transferred") {
    return {
      transferredFrom: pickFirst(data.transferredFrom, channelCallerNumber(data.transferee)),
      transferredTo: pickFirst(data.transferredTo, channelCallerNumber(data.target)),
      transferType: data.transferType ?? null,
    }
  }
  return { transferredFrom: null, transferredTo: null, transferType: null }
}

function messageCallType(direction: CallDirection, status: CallStatus): UtelMessageCallType {
  if (direction === CallDirection.outgoing) return "outgoing"
  if (status === CallStatus.missed || status === CallStatus.failed || status === CallStatus.busy) return "missed"
  return "incoming"
}

function messageText(callType: UtelMessageCallType): string {
  switch (callType) {
    case "outgoing":
      return "Chiquvchi qo'ng'iroq"
    case "missed":
      return "O'tkazib yuborilgan qo'ng'iroq"
    case "declined":
      return "Rad etilgan qo'ng'iroq"
    case "canceled":
      return "Bekor qilingan qo'ng'iroq"
    default:
      return "Kiruvchi qo'ng'iroq"
  }
}

/** Message call type/text for a (possibly re-resolved) call status. */
export function describeUtelCallMessage(
  direction: CallDirection,
  status: CallStatus,
): { messageCallType: UtelMessageCallType; messageText: string } {
  const callType = messageCallType(direction, status)
  return { messageCallType: callType, messageText: messageText(callType) }
}

export function normalizeUtelWebhookPayload(payload: UtelWebhookPayload): NormalizedUtelCall {
  const data = payload.data
  const history = data.name === "call_saved" ? data.call_history ?? null : null
  const call = data.call ?? null
  const cdr = call?.cdr ?? null
  const src = pickFirst(history?.src, cdr?.src, call?.src, channelCallerNumber(data.channel))
  const dst = pickFirst(history?.dst, cdr?.dst, call?.dst, channelCallerNumber(data.destChannel), call?.exten)
  const externalNumber = pickFirst(history?.external_number, cdr?.external_number)
  const direction = inferDirection({ history, call, src, dst })
  const status = inferStatus(data.name, data, history)
  const callerNumber = normalizePhoneNumber(src) ?? src ?? ""
  const calledNumber = normalizePhoneNumber(dst) ?? dst ?? ""
  const customerNumber = canonicalUtelCustomerNumber(
    direction === CallDirection.outgoing
      ? normalizePhoneNumber(dst) ?? dst
      : direction === CallDirection.incoming
        ? normalizePhoneNumber(src) ?? src
        : null,
  )
  const startedAt =
    parseDate(history?.date_time) ??
    parseDate(cdr?.started_at) ??
    parseDate(data.channel?.creationtime) ??
    new Date()
  const durationSeconds = positiveInt(history?.duration ?? cdr?.duration)
  const conversationSeconds = positiveInt(history?.conversation ?? cdr?.conversation)
  const endedAt =
    parseDate(cdr?.ended_at) ??
    (history && durationSeconds > 0 ? new Date(startedAt.getTime() + durationSeconds * 1000) : null)
  const answeredAt = parseDate(cdr?.answered_at)
  const extension = ownerExtensionFromData({ history, call, data, direction, src, dst })
  const transfer = transferFields(data)
  const callType = messageCallType(direction, status)

  return {
    eventName: data.name,
    callId: callIdFromData(data),
    domain: normalizeUtelDomain(data.domain),
    direction,
    status,
    callerNumber,
    calledNumber,
    externalNumber,
    customerNumber,
    extension,
    ownerExtension: extension,
    startedAt,
    answeredAt,
    endedAt,
    durationSeconds,
    conversationSeconds,
    recordingUtelUrl: history?.recorded_file_url ?? null,
    transferredFrom: transfer.transferredFrom,
    transferredTo: transfer.transferredTo,
    transferType: transfer.transferType,
    messageText: messageText(callType),
    messageCallType: callType,
  }
}

export function normalizeUtelCallHistoryRecord(input: {
  domain: string
  record: UtelCallHistoryRecord
}): NormalizedUtelCall {
  return normalizeUtelWebhookPayload({
    time: input.record.date_time,
    data: {
      name: "call_saved",
      domain: input.domain,
      call_history: input.record,
    },
  })
}
