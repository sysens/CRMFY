import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/server/redis", () => ({ redis: {} }))
vi.mock("@/lib/server/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))
vi.mock("@/lib/server/app-url", () => ({ getAppUrlBase: () => "https://crm.test" }))
vi.mock("@/lib/server/events", () => ({ emitEvent: vi.fn(), recordTimelineEvent: vi.fn() }))

import { GET as openClick } from "@/app/api/public/email/click/[token]/route"
import { GET as openPixel } from "@/app/api/public/email/open/[token]/route"
import { textToEmailHtml } from "@/lib/server/automations/templates"
import { buildTrackedEmailHtml, verifyEmailTrackingToken } from "@/lib/server/email-tracking"

describe("robot xatlaridagi havolalar", () => {
  beforeEach(() => vi.stubEnv("EMAIL_TRACKING_SECRET", "test-email-tracking-secret-32-chars"))
  afterEach(() => vi.unstubAllEnvs())

  it("matndagi manzilni havolaga aylantiradi va bosilganda aslidagi manzilga olib boradi", () => {
    const html = textToEmailHtml("Salom!\nTo'lov: https://pay.test/?id=7&amp;lang=uz.\nRahmat")
    expect(html).toBe(
      'Salom!<br>\nTo\'lov: <a href="https://pay.test/?id=7&amp;lang=uz">https://pay.test/?id=7&amp;lang=uz</a>.<br>\nRahmat'
    )

    const tracked = buildTrackedEmailHtml({
      html,
      workspaceId: "ws-1",
      dealId: "deal-1",
      contactId: null,
      recipient: "ali@example.test",
    })
    const token = /\/api\/public\/email\/click\/([^"]+)"/.exec(tracked)?.[1] ?? ""
    expect(verifyEmailTrackingToken(decodeURIComponent(token))).toMatchObject({
      payload: { kind: "click", targetUrl: "https://pay.test/?id=7&lang=uz" },
    })
  })

  it("buzilgan havola server xatosi emas, odatdagi javobni oladi", async () => {
    const request = new NextRequest("https://crm.test/api/public/email/x/abc%25")
    const context = { params: Promise.resolve({ token: "abc%" }) }

    expect((await openClick(request, context)).status).toBe(400)
    expect((await openPixel(request, context)).status).toBe(200)
  })

  it("tayyor HTML shablon va mavjud havolalarga tegmaydi", () => {
    const template = '<p>Salom <a href="https://a.test">sayt</a>\nhttps://b.test</p>'
    expect(textToEmailHtml(template)).toBe(template)
    expect(textToEmailHtml('<a href="https://a.test">https://a.test</a>')).toBe('<a href="https://a.test">https://a.test</a>')
    // Mijoz qiymatidan kelgan escape qilingan qo'shtirnoq manzilga qo'shilib ketmaydi.
    expect(textToEmailHtml("&quot;https://a.test&quot;")).toBe('&quot;<a href="https://a.test">https://a.test</a>&quot;')
  })
})
