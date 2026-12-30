import { describe, expect, it } from "vitest"

import {
  canonicalUtelCustomerNumber,
  describeUtelCallMessage,
  normalizeUtelWebhookPayload,
  phoneSearchCandidates,
} from "@/lib/server/utel/payload"
import { CallDirection, CallStatus } from "@/lib/shared/prisma-enums"

describe("Utel phone matching", () => {
  it("matches 998-prefixed contacts from a 9-digit (softphone) number", () => {
    const candidates = phoneSearchCandidates("901112233")
    expect(candidates).toEqual(expect.arrayContaining(["901112233", "998901112233", "+998901112233"]))
  })

  it("matches 9-digit contacts from a 998-prefixed number", () => {
    const candidates = phoneSearchCandidates("998901112233")
    expect(candidates).toEqual(expect.arrayContaining(["998901112233", "+998901112233", "901112233"]))
  })

  it("matches foreign numbers saved with a plus", () => {
    expect(phoneSearchCandidates("79161234567")).toEqual(expect.arrayContaining(["79161234567", "+79161234567"]))
  })

  it("matches Turkish contacts saved without the country code", () => {
    expect(phoneSearchCandidates("+905321234567")).toEqual(expect.arrayContaining(["5321234567", "+5321234567"]))
  })

  it("canonicalizes 9-digit customer numbers to 998XXXXXXXXX", () => {
    expect(canonicalUtelCustomerNumber("901112233")).toBe("998901112233")
    expect(canonicalUtelCustomerNumber("998901112233")).toBe("998901112233")
    expect(canonicalUtelCustomerNumber("+905301234567")).toBe("+905301234567")
    expect(canonicalUtelCustomerNumber("100")).toBe("100")
    expect(canonicalUtelCustomerNumber(null)).toBeNull()
  })

  it("uses the canonical number for outgoing softphone calls (998 stripped by the dialer)", () => {
    const normalized = normalizeUtelWebhookPayload({
      time: "12:00:00",
      data: {
        name: "call_started",
        domain: "cc999.utel.uz",
        call: { id: "call-out-1", src: "100", dst: "901112233" },
      },
    })
    expect(normalized.direction).toBe(CallDirection.outgoing)
    expect(normalized.customerNumber).toBe("998901112233")
  })

  it("describes the message for a re-resolved status", () => {
    expect(describeUtelCallMessage(CallDirection.incoming, CallStatus.answered)).toEqual({
      messageCallType: "incoming",
      messageText: "Kiruvchi qo'ng'iroq",
    })
    expect(describeUtelCallMessage(CallDirection.incoming, CallStatus.missed).messageCallType).toBe("missed")
    expect(describeUtelCallMessage(CallDirection.outgoing, CallStatus.ended).messageCallType).toBe("outgoing")
  })
})
