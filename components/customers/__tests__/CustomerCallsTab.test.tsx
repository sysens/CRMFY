import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, expect, it } from "vitest"
import "@testing-library/jest-dom"

import { CustomerCallsTab } from "@/components/customers/CustomerCallsTab"
import type { CustomerProfile, CustomerProfileCall } from "@/lib/types/customer-profile"

afterEach(cleanup)

const profile = (count: number) =>
  ({
    calls: Array.from({ length: count }, (_, i) => ({
      id: `call-${i}`,
      direction: "incoming",
      status: "ended",
      startedAt: "2026-05-01T09:00:00.000Z",
    })) as CustomerProfileCall[],
  }) as CustomerProfile

it("tells that older calls are left out once the list is full", () => {
  const { rerender } = render(<CustomerCallsTab profile={profile(49)} />)
  expect(screen.queryByText(/Oxirgi 50 ta/)).not.toBeInTheDocument()

  rerender(<CustomerCallsTab profile={profile(50)} />)
  expect(screen.getByText("Oxirgi 50 ta qo'ng'iroq ko'rsatilgan.")).toBeInTheDocument()
})

it("does not show the ringing time of an unanswered call as talk time", () => {
  const call = (status: string) =>
    ({
      calls: [
        { id: status, direction: "incoming", status, startedAt: "2026-05-01T09:00:00.000Z", durationSeconds: 20, conversationSeconds: 0 },
      ] as CustomerProfileCall[],
    }) as CustomerProfile

  const { rerender } = render(<CustomerCallsTab profile={call("missed")} />)
  expect(screen.queryByText("20 s")).not.toBeInTheDocument()

  rerender(<CustomerCallsTab profile={call("ended")} />)
  expect(screen.getByText("20 s")).toBeInTheDocument()
})
