import { expect, it, vi } from "vitest"

import { getZonedPeriodBoundaries } from "@/lib/server/services/dashboard/types"
import { parseDealBoardSearchParams } from "@/lib/server/services/deal/deal-board-query"

it("uses the workspace day boundaries like the dashboard and ignores the browser offset", () => {
  vi.useFakeTimers({ now: new Date("2026-10-10T21:30:00.000Z") })
  try {
    // Brauzer — Toshkent (UTC+5, u yerda allaqachon 11-oktabr), workspace — UTC
    const params = new URLSearchParams({ period: "today", tzOffsetMinutes: "-300" })

    const { dateRange } = parseDealBoardSearchParams(params, "UTC")
    const dashboard = getZonedPeriodBoundaries("today", "UTC")

    expect(dateRange).toEqual({ field: "createdAt", start: dashboard.start, end: dashboard.end })
    expect(dateRange?.start.toISOString()).toBe("2026-10-10T00:00:00.000Z")
    expect(parseDealBoardSearchParams(params, "Asia/Tashkent").dateRange?.start.toISOString()).toBe("2026-10-10T19:00:00.000Z")
  } finally {
    vi.useRealTimers()
  }
})
