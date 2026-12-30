import { createHash } from "crypto"

import { logger } from "@/lib/server/logger"
import type {
  SipOriginateResult,
  SipuniCredentials,
  SipuniSecrets,
  SipWebhookEventType,
  SipWebhookPayload,
} from "./sip.types"

const SIPUNI_API_BASE = "https://sipuni.com/api"
const SIPUNI_CALL_EXTERNAL_PATH = "/callback/call_external"
const SIPUNI_REQUEST_TIMEOUT_MS = 15_000

export function buildSipuniHash(input: {
  phoneFrom: string
  phoneTo: string
  sipnumber: string
  sipnumber2: string
  user: string
  secret: string
}): string {
  const payload = [
    input.phoneFrom,
    input.phoneTo,
    input.sipnumber,
    input.sipnumber2,
    input.user,
    input.secret,
  ].join("+")
  return createHash("md5").update(payload).digest("hex")
}

function compactPhone(phone: string): string {
  return phone.replace(/\D/g, "")
}

export async function originateSipuniCall(input: {
  accountId: string
  credentials: SipuniCredentials
  secrets: SipuniSecrets
  phoneNumber: string
}): Promise<SipOriginateResult> {
  const phoneTo = compactPhone(input.phoneNumber)
  const phoneFrom = compactPhone(input.credentials.callerId ?? input.credentials.phoneNumber)
  const sipnumber = input.credentials.sipnumber
  const sipnumber2 = input.credentials.sipnumber2 ?? ""
  const user = input.credentials.sipuniUser
  const secret = input.secrets.sipuniSecret

  const hash = buildSipuniHash({
    phoneFrom,
    phoneTo,
    sipnumber,
    sipnumber2,
    user,
    secret,
  })

  const body = new URLSearchParams({
    phoneFrom,
    phoneTo,
    sipnumber,
    sipnumber2,
    user,
    hash,
  })

  const url = `${SIPUNI_API_BASE}${SIPUNI_CALL_EXTERNAL_PATH}`
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json, text/plain, */*",
      },
      body: body.toString(),
      redirect: "manual",
      signal: AbortSignal.timeout(SIPUNI_REQUEST_TIMEOUT_MS),
    })

    if (!response.ok) {
      // Upstream javob tanasi mijozga qaytarilmaydi — faqat server logida (qisqartirilgan).
      const detail = await response.text().catch(() => "")
      logger.warn(
        { accountId: input.accountId, status: response.status, body: detail.slice(0, 300) },
        "[sip] Sipuni originate rejected",
      )
      return {
        success: false,
        accountId: input.accountId,
        reason: "pbx_request_failed",
        detail: `Sipuni HTTP ${response.status}`,
      }
    }

    const text = await response.text().catch(() => "")
    const refusal = readRefusal(text)
    if (refusal) {
      logger.warn({ accountId: input.accountId, body: text.slice(0, 300) }, "[sip] Sipuni refused the call")
      return { success: false, accountId: input.accountId, reason: "pbx_request_failed", detail: refusal }
    }
    const externalCallId = extractCallId(text)
    return {
      success: true,
      accountId: input.accountId,
      externalCallId,
      provider: "sipuni",
    }
  } catch (error) {
    logger.warn({ err: error, accountId: input.accountId }, "[sip] Sipuni originate failed")
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")
    return {
      success: false,
      accountId: input.accountId,
      reason: "pbx_request_failed",
      detail: timedOut ? "Sipuni javob bermadi (timeout)" : "Sipuni bilan bog'lanib bo'lmadi",
    }
  }
}

/**
 * Sipuni rad javobini ham HTTP 200 bilan qaytaradi (JSON'da natija va buyurtma ID'si).
 * Maydon nomlari hujjatda yozilmagan, shuning uchun faqat aniq rad belgisi xato deb olinadi.
 */
function readRefusal(responseBody: string): string | null {
  let body: Record<string, unknown> | null
  try {
    body = JSON.parse(responseBody) as Record<string, unknown> | null
  } catch {
    return null
  }
  if (!body || typeof body !== "object" || (body.success !== false && !body.error)) return null
  const message = [body.message, body.error].find((value) => typeof value === "string" && value.trim())
  return typeof message === "string" ? `Sipuni: ${message.trim().slice(0, 200)}` : "Sipuni qo'ng'iroqni rad etdi"
}

function extractCallId(responseBody: string): string | null {
  if (!responseBody) return null
  try {
    const parsed = JSON.parse(responseBody) as { id?: string; callId?: string; call_id?: string }
    return parsed.id ?? parsed.callId ?? parsed.call_id ?? null
  } catch {
    const match = responseBody.match(/([0-9a-f-]{8,})/i)
    return match?.[1] ?? null
  }
}

type SipuniDirection = NonNullable<SipWebhookPayload["direction"]>

const SIPUNI_DIRECTION_MAP: Record<string, SipuniDirection> = {
  incoming: "in",
  inbound: "in",
  in: "in",
  outgoing: "out",
  outbound: "out",
  out: "out",
}

/**
 * Rasmiy format: event 1 = boshlanish, 2 = tugash (status bilan), 3 = javob, 4 = o'tkazishdagi oraliq tugash.
 * https://doc.sipuni.com/articles/636-640--otpravka-sobytij-http/
 */
const SIPUNI_OUTCOME_MAP: Record<string, SipWebhookEventType> = {
  missed: "call.missed",
  busy: "call.missed",
  noanswer: "call.missed",
  cancel: "call.missed",
  congestion: "call.missed",
  chanunavail: "call.missed",
  "3": "call.answered",
  answered: "call.answered",
  answer: "call.completed",
  completed: "call.completed",
  finished: "call.completed",
  hangup: "call.completed",
}

export type SipuniWebhookInput = Record<string, unknown>

function pickString(raw: SipuniWebhookInput, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = raw[key]
    if (typeof value === "string" && value.length > 0) return value
    if (typeof value === "number") return String(value)
  }
  return undefined
}

export function normalizeSipuniWebhook(
  raw: SipuniWebhookInput,
  accountId: string
): SipWebhookPayload | null {
  const externalCallId = pickString(raw, "callId", "call_id", "id", "uniqueId", "unique_id")
  if (!externalCallId) return null

  const event = pickString(raw, "event")
  if (event === "4") return null

  const srcType = pickString(raw, "src_type")
  // 1 = tashqi, 2 = ichki raqam. Ikkalasi ham ichki bo'lsa mijoz yo'q.
  if (srcType === "2" && pickString(raw, "dst_type") === "2") return null

  const words = [pickString(raw, "status"), pickString(raw, "direction"), pickString(raw, "type"), event].map(
    (word) => word?.toLowerCase() ?? ""
  )
  const outcome = words.map((word) => SIPUNI_OUTCOME_MAP[word]).find(Boolean)
  let knownDirection = words.map((word) => SIPUNI_DIRECTION_MAP[word]).find(Boolean)
  if (srcType) knownDirection = srcType === "2" ? "out" : "in"
  if (!outcome && !knownDirection) return null

  const direction = knownDirection ?? "in"
  // Mijoz javob bermagan chiquvchi qo'ng'iroq "o'tkazib yuborilgan" emas.
  const type =
    direction === "out" && (!outcome || outcome === "call.missed") ? "call.outbound" : outcome ?? "call.inbound"

  const phoneNumber =
    direction === "in"
      ? pickString(raw, "from", "src_num", "callerNumber", "caller_number", "number")
      : pickString(raw, "to", "dst_num", "calledNumber", "called_number", "number")

  if (!phoneNumber) return null

  const duration = parseDuration(raw["duration"]) ?? talkSeconds(raw)
  const occurredAt = resolveOccurredAt(
    pickString(raw, "occurredAt", "occurred_at"),
    raw["timestamp"] ?? raw["time"]
  )

  return {
    accountId,
    eventId: externalCallId,
    type,
    direction,
    externalCallId,
    phoneNumber,
    durationSeconds: duration,
    occurredAt,
    recordingUrl: pickString(raw, "recordUrl", "record_url", "recording_url", "call_record_link"),
  }
}

/** Rasmiy formatda davomiylik yo'q: tugash vaqtidan javob vaqti ayiriladi (javobsiz qo'ng'iroqda u 0). */
function talkSeconds(raw: SipuniWebhookInput): number | undefined {
  const answeredAt = parseDuration(raw["call_answer_timestamp"])
  const endedAt = parseDuration(raw["timestamp"])
  return answeredAt && endedAt && endedAt >= answeredAt ? endedAt - answeredAt : undefined
}

function parseDuration(value: unknown): number | undefined {
  if (value == null) return undefined
  const num = typeof value === "number" ? value : Number.parseInt(String(value), 10)
  if (!Number.isFinite(num) || num < 0) return undefined
  return num
}

function resolveOccurredAt(occurredAt: string | undefined, timestamp: unknown): string | undefined {
  if (occurredAt) return occurredAt
  if (timestamp == null) return undefined
  const num = typeof timestamp === "number" ? timestamp : Number.parseInt(String(timestamp), 10)
  if (!Number.isFinite(num)) return undefined
  const ms = num > 10_000_000_000 ? num : num * 1000
  return new Date(ms).toISOString()
}
