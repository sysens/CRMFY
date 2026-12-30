import { describe, expect, it } from "vitest"

import { getApplicationStatusDates } from "@/lib/shared/application-workflow"

const old = new Date("2026-01-01T00:00:00.000Z")
const now = new Date("2026-03-01T00:00:00.000Z")
const none = { submittedAt: null, acceptedAt: null, rejectedAt: null }

describe("getApplicationStatusDates", () => {
  it("stamps the real submission after a mistaken one was moved back", () => {
    const back = getApplicationStatusDates({ ...none, status: "SUBMITTED", submittedAt: old }, "PREPARING", now)
    expect(back).toEqual(none)
    expect(getApplicationStatusDates({ ...none, ...back, status: "PREPARING" }, "SUBMITTED", now)).toEqual({
      ...none,
      submittedAt: now,
    })
  })

  it("keeps the acceptance date for an enrolled student and drops it on rejection", () => {
    const accepted = { ...none, submittedAt: old, acceptedAt: old, status: "ACCEPTED" as const }
    expect(getApplicationStatusDates(accepted, "ENROLLED", now)).toEqual({ ...none, submittedAt: old, acceptedAt: old })
    expect(getApplicationStatusDates(accepted, "REJECTED", now)).toEqual({ submittedAt: old, acceptedAt: null, rejectedAt: now })
  })

  it("leaves the history alone when nothing changes or the application is cancelled", () => {
    const accepted = { ...none, submittedAt: old, acceptedAt: old, status: "ACCEPTED" as const }
    expect(getApplicationStatusDates(accepted, "ACCEPTED", now)).toEqual({})
    expect(getApplicationStatusDates(accepted, "CANCELLED", now)).toEqual({})
  })
})
