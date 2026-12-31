import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"

import { Timeline } from "@/components/Timeline"
import { getAutomationEventDetails } from "./automationTimeline"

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

  const rows = (payload: Record<string, unknown>) =>
    getAutomationEventDetails(payload).map(({ label, value }) => `${label}: ${value.replace(/\s/g, " ")}`)

  it("shows the values a robot collected without internal IDs", () => {
    expect(
      rows({
        values: { paymentId: "pay-1", status: "paid", amountCents: 150000000, provider: null, taxId: "123" },
        via: "automation",
      })
    ).toEqual(["Holat: To'langan", "Summa: 1 500 000", "taxId: 123"])
    expect(
      rows({
        values: {
          serviceType: { id: "s-1", key: "ielts", name: "IELTS" },
          education: { university: { id: "u-1", name: "INHA", city: "Toshkent" }, faculty: null },
          paymentLink: { id: "l-1", products: [{ name: "Kurs", amountCents: 100 }] },
        },
      })
    ).toEqual(["Xizmat turi: IELTS", "Universitet: INHA", "Universitet, shahar: Toshkent", "To'lov havolasi, mahsulotlar: Kurs"])
    expect(rows({ fields: { id: "t-1", isDone: false } })).toEqual(["Bajarilgan: Yo'q"])
    expect(rows({ values: { amountCents: null } })).toEqual(["Natija: ma'lumot topilmadi"])
  })

  it("tells which workflow changed what", () => {
    expect(rows({ workflowName: "Katta bitim", change: "Mas'ul: Aziza" })).toEqual([
      "Jarayon: Katta bitim",
      "O'zgarish: Mas'ul: Aziza",
    ])
  })

  it("never shows the raw text of an error", () => {
    expect(rows({ error: "Invalid `prisma.internalChat.create()` invocation in C:\\app\\file.ts" })).toEqual([
      "Sabab: ichki xato, administratorga ayting",
    ])
    expect(rows({ error: "employee_sms_failed:Ali: 401" })).toEqual(["Sabab: SMS provayder xabarni qabul qilmadi"])
    expect(rows({ reason: "email: email_send_failed; sms: sms_provider_not_configured" })).toEqual([
      "Sabab: email: email serveri xatni qabul qilmadi; SMS: SMS provayder ulanmagan",
    ])
    expect(rows({ reason: "Mijoz rad etdi" })).toEqual(["Sabab: Mijoz rad etdi"])
  })
})
