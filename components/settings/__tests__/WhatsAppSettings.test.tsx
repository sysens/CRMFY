import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import "@testing-library/jest-dom"

import WhatsAppSettings from "@/components/settings/WhatsAppSettings"
import { ConfirmProvider } from "@/components/ui/confirm-dialog"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"

vi.mock("@/lib/client/fetch-with-csrf", () => ({ fetchWithCsrf: vi.fn() }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const notConnected = {
  account: null,
  webhookUrl: "https://crm.test/api/public/whatsapp/webhook",
  verifyTokenConfigured: true,
  apiConfigured: false,
}
const mockStatus = (status: number, body: unknown) =>
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })))
const renderCard = () =>
  render(
    <ConfirmProvider>
      <WhatsAppSettings />
    </ConfirmProvider>
  )

describe("WhatsAppSettings", () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it("connects a Cloud API number with its own credentials", async () => {
    mockStatus(200, notConnected)
    vi.mocked(fetchWithCsrf).mockResolvedValue(new Response("{}", { status: 200 }))
    renderCard()

    await screen.findByText("Offline")
    fireEvent.click(screen.getByRole("button", { name: "Ulash" }))
    expect(screen.getByLabelText(/Webhook URL/)).toHaveValue(notConnected.webhookUrl)
    expect(screen.getByLabelText(/Phone number ID/)).toBeRequired()
    expect(screen.getByLabelText(/Access token/)).toBeRequired()

    fireEvent.change(screen.getByLabelText(/WhatsApp raqamingiz/), { target: { value: "+998901234567" } })
    fireEvent.change(screen.getByLabelText(/Phone number ID/), { target: { value: "123456789012345" } })
    fireEvent.change(screen.getByLabelText(/Access token/), { target: { value: "test-token-0123456789" } })
    fireEvent.submit(screen.getByLabelText(/Access token/).closest("form")!)

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
    const [url, init] = vi.mocked(fetchWithCsrf).mock.calls[0]
    expect(url).toBe("/api/integrations/whatsapp/connect")
    expect(JSON.parse(String(init?.body))).toEqual({
      name: "WhatsApp",
      phoneNumber: "+998901234567",
      phoneNumberId: "123456789012345",
      accessToken: "test-token-0123456789",
    })
  })

  it("lets the server credentials be used, but not half of the own ones", async () => {
    mockStatus(200, { ...notConnected, apiConfigured: true })
    renderCard()

    await screen.findByText("Offline")
    fireEvent.click(screen.getByRole("button", { name: "Ulash" }))
    expect(screen.getByLabelText(/Access token/)).not.toBeRequired()

    fireEvent.change(screen.getByLabelText(/Phone number ID/), { target: { value: "123456789012345" } })
    expect(screen.getByLabelText(/Access token/)).toBeRequired()
  })

  it("is hidden from a user who may not edit integrations", async () => {
    mockStatus(403, { error: "Forbidden" })
    renderCard()

    await waitFor(() => expect(screen.queryByText("WhatsApp Business")).not.toBeInTheDocument())
  })
})
