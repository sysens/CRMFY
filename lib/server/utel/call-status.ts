import { CallStatus } from "@/lib/shared/prisma-enums"

import type { UtelWebhookEvent } from "./types"

/**
 * Utel qo'ng'iroq statusining "oldinga siljish" qoidalari.
 *
 * Webhook'lar kechikib yoki tartibsiz kelishi mumkin (masalan, call_saved'dan keyin dial_started).
 * Status faqat oldinga siljiydi: ringing < answered < yakuniy (ended/missed/busy/failed).
 * Yakuniy status qayta ochilmaydi; uni faqat qo'ng'iroq darajasidagi yakuniy event
 * (call_ended / call_saved) aniqlashtirishi mumkin.
 */

const TERMINAL_CALL_STATUSES = new Set<CallStatus>([
  CallStatus.ended,
  CallStatus.missed,
  CallStatus.busy,
  CallStatus.failed,
])

/** Call-level events that mean the whole call is over (a dial leg ending is not). */
const FINAL_UTEL_EVENTS = new Set<UtelWebhookEvent>(["call_ended", "call_saved"])

export function isTerminalCallStatus(status: CallStatus | null | undefined): boolean {
  return Boolean(status && TERMINAL_CALL_STATUSES.has(status))
}

export function isFinalUtelEvent(eventName: UtelWebhookEvent): boolean {
  return FINAL_UTEL_EVENTS.has(eventName)
}

export function callStatusRank(status: CallStatus): number {
  if (status === CallStatus.ringing) return 0
  if (status === CallStatus.answered) return 1
  return 2
}

export function resolveUtelCallStatus(input: {
  previousStatus: CallStatus | null | undefined
  incomingStatus: CallStatus
  eventName: UtelWebhookEvent
}): CallStatus {
  const previous = input.previousStatus ?? null
  const finalEvent = isFinalUtelEvent(input.eventName)
  let incoming = input.incomingStatus

  // dial_ended faqat bitta operator liniyasi tugaganini bildiradi (navbat / ring-group'da
  // keyingi operator javob berishi mumkin) — u qo'ng'iroqni yakunlay olmaydi.
  if (!finalEvent && isTerminalCallStatus(incoming)) {
    incoming = previous ?? CallStatus.ringing
  }

  if (!previous) return incoming

  if (isTerminalCallStatus(previous)) {
    // Yakuniy status qayta ochilmaydi; faqat yakuniy event yakuniy natijani aniqlashtiradi.
    return finalEvent && isTerminalCallStatus(incoming) ? incoming : previous
  }

  return callStatusRank(incoming) >= callStatusRank(previous) ? incoming : previous
}
