import { describe, expect, it } from "vitest"

import { escapeCsvCell } from "@/lib/shared/csv"

describe("escapeCsvCell", () => {
  it("keeps negative numbers numeric but still guards formula-like text", () => {
    expect(escapeCsvCell(-5000)).toBe('"-5000"')
    expect(escapeCsvCell("-5000+cmd")).toBe('"\'-5000+cmd"')
    expect(escapeCsvCell("=SUM(1)")).toBe('"\'=SUM(1)"')
    expect(escapeCsvCell(null)).toBe('""')
  })
})
