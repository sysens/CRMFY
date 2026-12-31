import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom"

import { toast } from "sonner"

import WebhookSubscriptionsSettings from "@/components/settings/WebhookSubscriptionsSettings"

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
const mocks = vi.hoisted(() => ({ request: vi.fn(), confirmAsync: vi.fn() }))
vi.mock("@/lib/client/api", () => ({ api: { request: mocks.request } }))
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirmDialog: () => ({ confirmAsync: mocks.confirmAsync }) }))

const subscription = {
  id: "sub-1",
  url: "https://example.com/hook",
  events: ["*"],
  enabled: true,
  createdAt: "2026-01-01T00:00:00.000Z",
}

describe("WebhookSubscriptionsSettings", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.request.mockResolvedValue({ webhookSubscription: subscription })
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        Response.json(
          url.endsWith("/sub-1")
            ? { webhookSubscription: subscription }
            : { webhookSubscriptions: [subscription], availableEvents: ["*", "deal.created", "lead.created"] }
        )
      )
    )
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it("yetkazilmagan oxirgi xabarni ko'rsatadi", async () => {
    vi.mocked(fetch).mockResolvedValue(
      Response.json({
        webhookSubscriptions: [{ ...subscription, lastFailure: { at: "2026-05-01T10:00:00.000Z", error: "HTTP 503" } }],
        availableEvents: ["*"],
      })
    )
    render(<WebhookSubscriptionsSettings />)

    expect(await screen.findByText(/Oxirgi yetkazilmagan xabar: .*\(HTTP 503\)/)).toBeInTheDocument()
  })

  it("birinchi muvaffaqiyatsiz urinishdanoq \"Yoqilgan\" yonida muammoni aytadi", async () => {
    const lastFailure = { at: "2026-05-01T10:00:00.000Z", error: "HTTP 404", willRetry: true }
    vi.mocked(fetch).mockResolvedValue(
      Response.json({ webhookSubscriptions: [{ ...subscription, lastFailure }], availableEvents: ["*"] })
    )
    render(<WebhookSubscriptionsSettings />)

    expect(await screen.findByText(/Yetkazilmadi, qayta uriniladi: .*\(HTTP 404\)/)).toBeInTheDocument()
    expect(screen.getByText(/Yoqilgan, lekin xabar yetmayapti/)).toBeInTheDocument()
  })

  it("imzo kalitini nusxalaydi", async () => {
    const writeText = vi.fn(async () => undefined)
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } })
    vi.mocked(fetch).mockImplementation(async (url) =>
      Response.json(
        String(url).endsWith("/sub-1")
          ? { webhookSubscription: { ...subscription, secret: "whsec-1" } }
          : { webhookSubscriptions: [subscription], availableEvents: ["*"] }
      )
    )
    render(<WebhookSubscriptionsSettings />)
    fireEvent.click(await screen.findByRole("button", { name: "Ko'rish" }))
    fireEvent.click(await screen.findByRole("button", { name: "Nusxa olish" }))

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Nusxalandi"))
    expect(writeText).toHaveBeenCalledWith("whsec-1")
  })

  it("obunani faqat tasdiqdan keyin o'chiradi", async () => {
    render(<WebhookSubscriptionsSettings />)
    const button = await screen.findByRole("button", { name: "O'chirish" })

    mocks.confirmAsync.mockResolvedValueOnce(false)
    fireEvent.click(button)
    await waitFor(() => expect(mocks.confirmAsync).toHaveBeenCalledTimes(1))
    expect(mocks.request).not.toHaveBeenCalled()

    mocks.confirmAsync.mockResolvedValueOnce(true)
    fireEvent.click(button)
    await waitFor(() =>
      expect(mocks.request).toHaveBeenCalledWith("/api/webhook-subscriptions/sub-1", { method: "DELETE" })
    )
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Obuna o'chirildi"))
  })

  it("imzo kalitini faqat tasdiqdan keyin yangilaydi", async () => {
    render(<WebhookSubscriptionsSettings />)
    fireEvent.click(await screen.findByRole("button", { name: "Ko'rish" }))
    const button = await screen.findByRole("button", { name: "Kalitni yangilash" })

    mocks.confirmAsync.mockResolvedValueOnce(false)
    fireEvent.click(button)
    await waitFor(() => expect(mocks.confirmAsync).toHaveBeenCalledTimes(1))
    expect(mocks.request).not.toHaveBeenCalled()

    mocks.confirmAsync.mockResolvedValueOnce(true)
    fireEvent.click(button)
    await waitFor(() =>
      expect(mocks.request).toHaveBeenCalledWith(
        "/api/webhook-subscriptions/sub-1",
        expect.objectContaining({ method: "PUT", body: JSON.stringify({ regenerateSecret: true }) })
      )
    )
  })

  it("yangi obunada \"*\" va alohida voqealarni birga yubormaydi", async () => {
    render(<WebhookSubscriptionsSettings />)
    fireEvent.change(await screen.findByPlaceholderText("https://example.com/webhooks"), {
      target: { value: "https://example.com/new" },
    })
    fireEvent.click(await screen.findByLabelText("deal.created"))
    fireEvent.click(screen.getByLabelText("lead.created"))
    expect(screen.getByLabelText("*")).not.toBeChecked()

    fireEvent.click(screen.getByRole("button", { name: "Obunani yaratish" }))
    await waitFor(() => expect(mocks.request).toHaveBeenCalled())
    expect(JSON.parse(String(mocks.request.mock.calls[0]?.[1]?.body)).events).toEqual(["deal.created", "lead.created"])
  })

  it("tahrirda \"*\" belgilansa alohida voqealar olib tashlanadi", async () => {
    render(<WebhookSubscriptionsSettings />)
    fireEvent.click(await screen.findByRole("button", { name: "Ko'rish" }))
    await screen.findByRole("button", { name: "Kalitni yangilash" })
    const editBox = (event: string) => screen.getAllByLabelText(event)[1]

    fireEvent.click(editBox("deal.created"))
    expect(editBox("*")).not.toBeChecked()
    fireEvent.click(editBox("*"))
    expect(editBox("*")).toBeChecked()
    expect(editBox("deal.created")).not.toBeChecked()
  })

  it("kalit yangilanganda saqlanmagan URL va voqealar saqlanib qoladi", async () => {
    mocks.request.mockResolvedValue({ webhookSubscription: { ...subscription, secret: "whsec-new" } })
    mocks.confirmAsync.mockResolvedValue(true)
    render(<WebhookSubscriptionsSettings />)
    fireEvent.click(await screen.findByRole("button", { name: "Ko'rish" }))
    fireEvent.change(await screen.findByDisplayValue(subscription.url), { target: { value: "https://example.com/edited" } })
    fireEvent.click(screen.getAllByLabelText("deal.created")[1])

    fireEvent.click(screen.getByRole("button", { name: "Kalitni yangilash" }))

    expect(await screen.findByText("whsec-new")).toBeInTheDocument()
    expect(screen.getByDisplayValue("https://example.com/edited")).toBeInTheDocument()
    expect(screen.getAllByLabelText("deal.created")[1]).toBeChecked()
  })
})
