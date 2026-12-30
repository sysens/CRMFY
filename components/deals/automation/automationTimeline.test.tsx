import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"

import { Timeline } from "@/components/Timeline"

describe("automation events in the timeline", () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it("explains what the robot did and why it failed without technical keys", async () => {
    const via = "automation"
    vi.stubGlobal("fetch", vi.fn(async () =>
      Response.json({
        timeline: [
          {
            id: "event-1",
            type: "automation.email_sent",
            createdAt: "2026-01-01T10:00:00.000Z",
            payloadJson: { ruleId: "rule-1", actionId: "action-1", subject: "Shartnoma tayyor", via },
          },
          {
            id: "event-2",
            type: "automation.failed",
            createdAt: "2026-01-01T11:00:00.000Z",
            payloadJson: { ruleId: "rule-1", actionType: "send_sms", error: "employee_sms_provider_not_configured", via },
          },
          {
            id: "event-3",
            type: "automation.sms_failed",
            createdAt: "2026-01-01T12:00:00.000Z",
            payloadJson: { phone: null, reason: "sms_recipient_phone_missing", via },
          },
          {
            id: "event-4",
            type: "automation.payment_link_created",
            createdAt: "2026-01-01T13:00:00.000Z",
            payloadJson: { paymentLinkId: "link-1", publicUrl: "https://crm.test/api/public/payments/tok", via },
          },
        ],
      })
    ))

    const { container } = render(<Timeline entityType="deal" entityId="deal-1" />)

    expect(await screen.findByText("Robot email yubordi")).toBeTruthy()
    expect(screen.getByText("Shartnoma tayyor")).toBeTruthy()
    expect(screen.getByText("Robot amali bajarilmadi")).toBeTruthy()
    expect(screen.getByText("SMS provayder ulanmagan")).toBeTruthy()
    expect(screen.getByText("mijozning telefon raqami kiritilmagan")).toBeTruthy()
    expect(screen.getByRole("link").getAttribute("href")).toBe("https://crm.test/api/public/payments/tok")
    expect(container.textContent).not.toMatch(/ruleId|actionId|actionType|rule-1|via/)
  })
})
