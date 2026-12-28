import { describe, expect, it } from "vitest"

import {
  addZonedDays,
  formatUzDayMonthLabel,
  getTimeZoneOffsetMs,
  normalizeTimeZone,
  startOfZonedDay,
  startOfZonedMonth,
  startOfZonedWeek,
  startOfZonedYear,
  zonedDateKeyToUtc,
  zonedDayKey,
} from "@/lib/server/services/analytics/time-zone"

describe("time-zone helpers", () => {
  it("falls back to UTC for invalid zones", () => {
    expect(normalizeTimeZone("Not/AZone")).toBe("UTC")
    expect(normalizeTimeZone(undefined)).toBe("UTC")
    expect(normalizeTimeZone("Asia/Tashkent")).toBe("Asia/Tashkent")
  })

  it("computes offsets and local day boundaries", () => {
    const instant = new Date("2026-03-12T21:30:00.000Z") // 02:30 next day in Tashkent
    expect(getTimeZoneOffsetMs(instant, "Asia/Tashkent")).toBe(5 * 60 * 60 * 1000)
    expect(zonedDayKey(instant, "Asia/Tashkent")).toBe("2026-03-13")
    expect(zonedDayKey(instant, "UTC")).toBe("2026-03-12")
    expect(startOfZonedDay(instant, "Asia/Tashkent").toISOString()).toBe("2026-03-12T19:00:00.000Z")
    expect(addZonedDays(instant, 1, "Asia/Tashkent").toISOString()).toBe("2026-03-13T19:00:00.000Z")
  })

  it("handles DST transitions", () => {
    // 2026-03-08: US DST starts (02:00 -> 03:00) in America/New_York
    const dstDay = new Date("2026-03-08T15:00:00.000Z")
    expect(startOfZonedDay(dstDay, "America/New_York").toISOString()).toBe("2026-03-08T05:00:00.000Z")
    expect(addZonedDays(dstDay, 1, "America/New_York").toISOString()).toBe("2026-03-09T04:00:00.000Z")
  })

  it("computes month, year and week starts", () => {
    const instant = new Date("2026-10-02T10:00:00.000Z") // Friday
    expect(startOfZonedMonth(instant, "Asia/Tashkent").toISOString()).toBe("2026-09-30T19:00:00.000Z")
    expect(startOfZonedMonth(instant, "Asia/Tashkent", -1).toISOString()).toBe("2026-08-31T19:00:00.000Z")
    expect(startOfZonedYear(instant, "UTC").toISOString()).toBe("2026-01-01T00:00:00.000Z")
    expect(startOfZonedWeek(instant, "UTC").toISOString()).toBe("2026-09-28T00:00:00.000Z")
  })

  it("parses local date keys and formats Uzbek labels", () => {
    expect(zonedDateKeyToUtc("2026-10-05", "Asia/Tashkent")?.toISOString()).toBe("2026-10-04T19:00:00.000Z")
    expect(zonedDateKeyToUtc("2026-02-30", "UTC")).toBeNull()
    expect(formatUzDayMonthLabel(new Date("2026-10-04T20:00:00.000Z"), "Asia/Tashkent")).toBe("5 Okt")
  })
})
