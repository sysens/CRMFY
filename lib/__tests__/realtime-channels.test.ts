import { describe, expect, it } from "vitest"

import { getRealtimeScopeForEvent } from "@/lib/shared/realtime-channels"

describe("getRealtimeScopeForEvent", () => {
  it("deal create eventlarini deals kanaliga yo'naltiradi", () => {
    expect(getRealtimeScopeForEvent("deal.created")).toBe("deals")
    expect(getRealtimeScopeForEvent("deal_created")).toBe("deals")
  })

  it("lead eventlarini leads kanaliga yo'naltiradi", () => {
    expect(getRealtimeScopeForEvent("lead.created")).toBe("leads")
    expect(getRealtimeScopeForEvent("lead_updated")).toBe("leads")
  })
})
