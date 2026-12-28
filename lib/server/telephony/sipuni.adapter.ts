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

const SIPUNI_TYPE_MAP: Record<string, SipWebhookEventType> = {
  incoming: "call.inbound",
  inbound: "call.inbound",
  in: "call.inbound",
  outgoing: "call.outbound",
  outbound: "call.outbound",
  out: "call.outbound",
  missed: "call.missed",
  answered: "call.answered",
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

  const directionRaw =
    pickString(raw, "direction", "type", "event")?.toLowerCase() ?? ""
  const statusRaw = pickString(raw, "status")?.toLowerCase() ?? ""
  const type = resolveSipuniEventType(directionRaw, statusRaw)
  if (!type) return null

  const phoneNumber =
    type === "call.inbound" || type === "call.missed"
      ? pickString(raw, "from", "callerNumber", "caller_number", "number")
      : pickString(raw, "to", "calledNumber", "called_number", "number")

  if (!phoneNumber) return null

  const duration = parseDuration(raw["duration"])
  const occurredAt = resolveOccurredAt(
    pickString(raw, "occurredAt", "occurred_at"),
    raw["timestamp"] ?? raw["time"]
  )

  return {
    accountId,
    eventId: externalCallId,
    type,
    externalCallId,
    phoneNumber,
    durationSeconds: duration,
    occurredAt,
    recordingUrl: pickString(raw, "recordUrl", "record_url", "recording_url"),
  }
}

function resolveSipuniEventType(direction: string, status: string): SipWebhookEventType | null {
  if (status === "missed" || direction === "missed") return "call.missed"
  if (status === "answered") return "call.answered"
  if (status === "completed" || status === "finished" || status === "hangup") return "call.completed"
  return SIPUNI_TYPE_MAP[direction] ?? null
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
