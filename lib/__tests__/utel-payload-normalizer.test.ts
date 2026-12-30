import { describe, expect, it } from "vitest"

import {
  normalizeUtelCallHistoryRecord,
  normalizeUtelDomain,
  normalizeUtelWebhookPayload,
} from "@/lib/server/utel/payload"
import { CallDirection, CallStatus } from "@/lib/shared/prisma-enums"
import type { UtelCallHistoryRecord, UtelWebhookPayload } from "@/lib/server/utel/types"

describe("UTEL payload normalizer", () => {
  it("uses data.call.id and cdr fields for live call events", () => {
    const payload: UtelWebhookPayload = {
      time: "12:00:00",
      data: {
        name: "dial_answered",
        domain: "https://api.cc999.utel.uz",
        call: {
          id: "call-123",
          src: "998901112233",
          dst: "100",
          cdr: {
            id: "cdr-1",
            src: "998901112233",
            dst: "100",
            started_at: 1_780_000_000,
            answered_at: 1_780_000_010,
            conversation: 25,
          },
        },
        destChannel: {
          caller: { number: "100" },
        },
      },
    }

    const normalized = normalizeUtelWebhookPayload(payload)

    expect(normalized.callId).toBe("call-123")
    expect(normalized.domain).toBe("cc999.utel.uz")
    expect(normalized.direction).toBe(CallDirection.incoming)
    expect(normalized.status).toBe(CallStatus.answered)
    expect(normalized.ownerExtension).toBe("100")
    expect(normalized.customerNumber).toBe("998901112233")
  })

  it("uses call_history fields for call_saved events", () => {
    const history: UtelCallHistoryRecord = {
      id: 77,
      call_id: "history-call-1",
      date_time: "2026-05-25 10:00:00",
      src: "100",
      dst: "998901112233",
      external_number: "712300008",
      duration: 60,
      conversation: 45,
      type: { number: 2, name: "Outgoing" },
      status: { number: 1, name: "Answered" },
      recorded_file_url: "https://storage.utel.uz/record.wav",
    }

    const normalized = normalizeUtelCallHistoryRecord({
      domain: "cc999.utel.uz",
      record: history,
    })

    expect(normalized.callId).toBe("history-call-1")
    expect(normalized.direction).toBe(CallDirection.outgoing)
    expect(normalized.status).toBe(CallStatus.answered)
    expect(normalized.extension).toBe("100")
    expect(normalized.customerNumber).toBe("998901112233")
    expect(normalized.recordingUtelUrl).toBe("https://storage.utel.uz/record.wav")
    expect(normalized.conversationSeconds).toBe(45)
  })

  it.each([
    [{ number: 1, name: "Answered" }, CallStatus.answered],
    [{ number: 2, name: "Not answered" }, CallStatus.missed],
    [{ name: "Not answered" }, CallStatus.missed],
    [{ name: "No answer" }, CallStatus.missed],
    [{ name: "Not connected" }, CallStatus.missed],
    [{ name: "Answered" }, CallStatus.answered],
  ])("reads call history status %j", (status, expected) => {
    const record = {
      id: 78,
      call_id: "history-call-2",
      date_time: "2026-05-25 10:00:00",
      src: "998901112233",
      dst: "100",
      duration: 20,
      conversation: 0,
      type: { number: 1, name: "Incoming" },
      status,
    } as UtelCallHistoryRecord

    expect(normalizeUtelCallHistoryRecord({ domain: "cc999.utel.uz", record }).status).toBe(expected)
  })

  it("reads the zone-less call history time as Tashkent time", () => {
    const record = {
      id: 79,
      call_id: "history-call-3",
      date_time: "2026-05-25 10:00:00",
      src: "998901112233",
      dst: "100",
      type: { number: 1, name: "Incoming" },
      status: { number: 1, name: "Answered" },
    } as UtelCallHistoryRecord

    expect(normalizeUtelCallHistoryRecord({ domain: "cc999.utel.uz", record }).startedAt.toISOString()).toBe(
      "2026-05-25T05:00:00.000Z",
    )
  })

  const callEnded = (call: Record<string, unknown>) =>
    normalizeUtelWebhookPayload({
      time: "12:00:00",
      data: { name: "call_ended", domain: "cc999.utel.uz", call: { id: "call-9", ...call } },
    } as UtelWebhookPayload)

  it("does not turn a call between two extensions into a customer call", () => {
    const internal = callEnded({ src: "100", dst: "101", cdr: { src: "100", dst: "101", type: "internal" } })
    expect(internal.direction).toBe(CallDirection.internal)
    expect(internal.customerNumber).toBeNull()
  })

  it("credits an outgoing call to the extension that dialled it", () => {
    expect(callEnded({ src: "104", dst: "998901112233", cdr: { type: "outgoing", last_answered: "998901112233" } })).toMatchObject({
      direction: CallDirection.outgoing,
      ownerExtension: "104",
    })
  })

  it("calls call_ended missed only when nobody talked", () => {
    const ended = (conversation: number) =>
      callEnded({ src: "998901112233", dst: "100", connected: false, cdr: { duration: 110, conversation } }).status
    expect(ended(95)).toBe(CallStatus.ended)
    expect(ended(0)).toBe(CallStatus.missed)
  })

  it("maps blind and attended transfer payloads", () => {
    const blind: UtelWebhookPayload = {
      time: "12:00:00",
      data: {
        name: "call_blind_transferred",
        domain: "api.cc999.utel.uz",
        call: { id: "call-transfer-1", src: "998901112233", dst: "100" },
        transferee: { caller: { number: "100" } },
        to: "101",
      },
    }
    const attended: UtelWebhookPayload = {
      time: "12:00:00",
      data: {
        name: "call_attended_transferred",
        domain: "api.cc999.utel.uz",
        call: { id: "call-transfer-2", src: "998901112233", dst: "100" },
        call_first: { id: "call-transfer-2", exten: "100" },
        call_second: { id: "call-transfer-2b", exten: "102" },
      },
    }

    expect(normalizeUtelWebhookPayload(blind).transferType).toBe("blind")
    expect(normalizeUtelWebhookPayload(blind).transferredTo).toBe("101")
    expect(normalizeUtelWebhookPayload(attended).transferType).toBe("attended")
    expect(normalizeUtelWebhookPayload(attended).transferredFrom).toBe("100")
    expect(normalizeUtelWebhookPayload(attended).transferredTo).toBe("102")

    const documented = {
      time: "12:00:00",
      data: {
        name: "call_attended_transferred",
        domain: "api.cc999.utel.uz",
        call_first: { id: "call-transfer-3" },
        call_second: { id: "call-transfer-3b" },
        transferee: { caller: { number: "100" } },
        target: { caller: { number: "103" } },
      },
    } as UtelWebhookPayload
    expect(normalizeUtelWebhookPayload(documented)).toMatchObject({ transferredFrom: "100", transferredTo: "103" })
  })

  it("normalizes UTEL API domains before comparison", () => {
    expect(normalizeUtelDomain("https://api.cc999.utel.uz/api/v1")).toBe("cc999.utel.uz")
    expect(normalizeUtelDomain("api.cc999.utel.uz")).toBe("cc999.utel.uz")
  })
})
