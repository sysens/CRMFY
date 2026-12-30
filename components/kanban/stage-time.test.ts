import { describe, expect, it } from "vitest"
import { formatStageEnteredTime } from "./stage-time"

describe("formatStageEnteredTime", () => {
  it("bugungi karta uchun soatni, eskisi uchun sanani qaytaradi", () => {
    const now = new Date()
    const monthAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)

    expect(formatStageEnteredTime(now)).toMatch(/^\d{2}:\d{2}$/)
    expect(formatStageEnteredTime(monthAgo.toISOString())).toMatch(/^\d{1,2}-[a-z]{3}, \d{4}$/)
    expect(formatStageEnteredTime("xato")).toBeNull()
  })
})
