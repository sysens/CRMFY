import { describe, expect, it } from "vitest"

import { getZonedPeriodBoundaries } from "@/lib/server/services/dashboard/types"

describe("getZonedPeriodBoundaries", () => {
  // 2026-10-10 07:00 UTC = 12:00 Asia/Tashkent
  const now = new Date("2026-10-10T07:00:00.000Z")

  it("uses workspace-local month starts and an equal elapsed window for the previous period", () => {
    const { start, end, prevStart, prevEnd } = getZonedPeriodBoundaries("thisMonth", "Asia/Tashkent", undefined, undefined, now)

    expect(start.toISOString()).toBe("2026-09-30T19:00:00.000Z")
    expect(end.toISOString()).toBe(now.toISOString())
    expect(prevStart.toISOString()).toBe("2026-08-31T19:00:00.000Z")
    // Joriy oydan o'tgan vaqt (9 kun 12 soat) — o'tgan oyda ham shuncha
    expect(prevEnd.getTime() - prevStart.getTime()).toBe(end.getTime() - start.getTime())
  })

  it("compares today with the same part of yesterday", () => {
    const { start, prevStart, prevEnd } = getZonedPeriodBoundaries("today", "Asia/Tashkent", undefined, undefined, now)

    expect(start.toISOString()).toBe("2026-10-09T19:00:00.000Z")
    expect(prevStart.toISOString()).toBe("2026-10-08T19:00:00.000Z")
    expect(prevEnd.toISOString()).toBe("2026-10-09T07:00:00.000Z")
  })

  it("keeps full previous periods for completed periods", () => {
    const { start, end, prevStart, prevEnd } = getZonedPeriodBoundaries("lastMonth", "UTC", undefined, undefined, now)

    expect(start.toISOString()).toBe("2026-09-01T00:00:00.000Z")
    expect(end.toISOString()).toBe("2026-10-01T00:00:00.000Z")
    expect(prevStart.toISOString()).toBe("2026-08-01T00:00:00.000Z")
    expect(prevEnd.toISOString()).toBe(start.toISOString())
  })

  it("parses custom ranges as local days (inclusive end)", () => {
    const { start, end } = getZonedPeriodBoundaries("custom", "Asia/Tashkent", "2026-10-01", "2026-10-05", now)

    expect(start.toISOString()).toBe("2026-09-30T19:00:00.000Z")
    expect(end.toISOString()).toBe("2026-10-05T18:59:59.999Z")
  })
})
