import { describe, expect, it } from "vitest"

import {
  callStatusRank,
  isFinalUtelEvent,
  isTerminalCallStatus,
  resolveUtelCallStatus,
} from "@/lib/server/utel/call-status"
import { CallStatus } from "@/lib/shared/prisma-enums"
import type { UtelWebhookEvent } from "@/lib/server/utel/types"

function replay(events: Array<[UtelWebhookEvent, CallStatus]>): CallStatus | null {
  let status: CallStatus | null = null
  for (const [eventName, incomingStatus] of events) {
    status = resolveUtelCallStatus({ previousStatus: status, incomingStatus, eventName })
  }
  return status
}

describe("Utel call status rank", () => {
  it("ranks ringing < answered < terminal", () => {
    expect(callStatusRank(CallStatus.ringing)).toBeLessThan(callStatusRank(CallStatus.answered))
    for (const terminal of [CallStatus.ended, CallStatus.missed, CallStatus.busy, CallStatus.failed]) {
      expect(isTerminalCallStatus(terminal)).toBe(true)
      expect(callStatusRank(CallStatus.answered)).toBeLessThan(callStatusRank(terminal))
    }
    expect(isTerminalCallStatus(CallStatus.answered)).toBe(false)
    expect(isFinalUtelEvent("call_ended")).toBe(true)
    expect(isFinalUtelEvent("call_saved")).toBe(true)
    expect(isFinalUtelEvent("dial_ended")).toBe(false)
  })

  it("moves forward through a normal answered call", () => {
    expect(
      replay([
        ["call_started", CallStatus.ringing],
        ["dial_started", CallStatus.ringing],
        ["dial_answered", CallStatus.answered],
        ["call_ended", CallStatus.ended],
      ]),
    ).toBe(CallStatus.ended)
  })

  it("never rolls a terminal call back on late live events", () => {
    expect(
      replay([
        ["call_ended", CallStatus.missed],
        ["call_started", CallStatus.ringing],
        ["dial_answered", CallStatus.answered],
        ["dial_ended", CallStatus.ended],
      ]),
    ).toBe(CallStatus.missed)
  })

  it("does not move answered back to ringing", () => {
    expect(
      replay([
        ["dial_answered", CallStatus.answered],
        ["dial_started", CallStatus.ringing],
      ]),
    ).toBe(CallStatus.answered)
  })

  it("lets a final event refine a terminal outcome but not reopen it", () => {
    expect(
      replay([
        ["call_ended", CallStatus.ended],
        ["call_saved", CallStatus.missed],
      ]),
    ).toBe(CallStatus.missed)
    // call_saved history "answered" after call_ended keeps the terminal status
    expect(
      replay([
        ["call_ended", CallStatus.ended],
        ["call_saved", CallStatus.answered],
      ]),
    ).toBe(CallStatus.ended)
  })

  it("does not let a dial leg ending (queue / ring group) finish the call", () => {
    expect(
      replay([
        ["call_started", CallStatus.ringing],
        ["dial_started", CallStatus.ringing],
        ["dial_ended", CallStatus.missed], // operator 1 did not pick up
        ["dial_started", CallStatus.ringing],
        ["dial_answered", CallStatus.answered], // operator 2 answered
      ]),
    ).toBe(CallStatus.answered)
    expect(replay([["dial_ended", CallStatus.missed]])).toBe(CallStatus.ringing)
  })

  it("keeps call_saved history status for a call first seen at save time", () => {
    expect(replay([["call_saved", CallStatus.answered]])).toBe(CallStatus.answered)
    expect(replay([["call_saved", CallStatus.missed]])).toBe(CallStatus.missed)
  })
})
