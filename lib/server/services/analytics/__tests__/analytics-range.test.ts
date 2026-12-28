import { describe, expect, it } from "vitest"

import {
  ANALYTICS_RANGE_ERRORS,
  parseAnalyticsDateRange,
  resolveAnalyticsPeriod,
} from "@/lib/server/services/analytics/analytics-range"

describe("analytics date range", () => {
  it("returns empty range when nothing is provided", () => {
    expect(parseAnalyticsDateRange({ timeZone: "UTC" })).toEqual({ ok: true, range: { from: undefined, to: undefined } })
    expect(parseAnalyticsDateRange({ from: "", to: "  ", timeZone: "UTC" })).toEqual({
      ok: true,
      range: { from: undefined, to: undefined },
    })
  })

  it("interprets date-only values as whole local days in the workspace time zone", () => {
    const result = parseAnalyticsDateRange({ from: "2026-03-01", to: "2026-03-31", timeZone: "Asia/Tashkent" })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.range.from?.toISOString()).toBe("2026-02-28T19:00:00.000Z")
    expect(result.range.to?.toISOString()).toBe("2026-03-31T18:59:59.999Z")
  })

  it("accepts full ISO timestamps as exact instants", () => {
    const result = parseAnalyticsDateRange({ from: "2026-03-01T10:00:00.000Z", timeZone: "UTC" })
    expect(result).toEqual({ ok: true, range: { from: new Date("2026-03-01T10:00:00.000Z"), to: undefined } })
  })

  it("rejects malformed and inverted ranges", () => {
    expect(parseAnalyticsDateRange({ from: "abc", timeZone: "UTC" })).toEqual({
      ok: false,
      error: ANALYTICS_RANGE_ERRORS.invalidFrom,
    })
    expect(parseAnalyticsDateRange({ to: "2026-02-30", timeZone: "UTC" })).toEqual({
      ok: false,
      error: ANALYTICS_RANGE_ERRORS.invalidTo,
    })
    expect(parseAnalyticsDateRange({ from: "2026-05-10", to: "2026-05-01", timeZone: "UTC" })).toEqual({
      ok: false,
      error: ANALYTICS_RANGE_ERRORS.invertedRange,
    })
  })

  it("defaults to the last 12 calendar months in the workspace time zone", () => {
    const now = new Date("2026-10-02T12:00:00.000Z")
    const period = resolveAnalyticsPeriod({}, "Asia/Tashkent", now)
    expect(period.from.toISOString()).toBe("2025-10-31T19:00:00.000Z")
    expect(period.to).toBeUndefined()

    const anchored = resolveAnalyticsPeriod({ to: new Date("2026-03-15T00:00:00.000Z") }, "UTC", now)
    expect(anchored.from.toISOString()).toBe("2025-04-01T00:00:00.000Z")
  })
})
