import { describe, expect, it } from "vitest"
import { formatUzDate } from "@/lib/shared/uz-date"

const timeZone = "Asia/Tashkent"

describe("formatUzDate", () => {
  it("oy va hafta kunini o'zbekcha nom bilan yozadi", () => {
    const value = "2026-12-29T09:05:00.000Z"

    expect(formatUzDate(value, { timeZone })).toBe("29-dek")
    expect(formatUzDate(value, { month: "long", timeZone, year: true })).toBe("29-dekabr, 2026")
    expect(formatUzDate(value, { time: true, timeZone, year: true })).toBe("29-dek, 2026, 14:05")
    expect(formatUzDate(value, { timeZone, weekday: true })).toBe("sesh, 29-dek")
  })

  it("timeZone bo'yicha kun, oy va yilni almashtiradi, yarim tunni 00:00 deb yozadi", () => {
    const newYear = new Date("2026-12-31T19:00:00.000Z")

    expect(formatUzDate(newYear, { time: true, timeZone, weekday: true, year: true })).toBe("jum, 1-yan, 2027, 00:00")
    expect(formatUzDate(newYear, { timeZone: "UTC", year: true })).toBe("31-dek, 2026")
  })

  it("yaroqsiz sanada xato tashlamaydi", () => {
    expect(formatUzDate("xato")).toBe("—")
  })
})
