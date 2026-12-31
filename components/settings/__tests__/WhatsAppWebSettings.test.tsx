import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import "@testing-library/jest-dom"
import { toast } from "sonner"

import { WhatsAppWebSettings } from "@/components/settings/WhatsAppWebSettings"
import { ConfirmProvider } from "@/components/ui/confirm-dialog"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"

vi.mock("@/lib/client/fetch-with-csrf", () => ({ fetchWithCsrf: vi.fn() }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("qrcode", () => ({ default: { toDataURL: async (code: string) => `data:image/png;base64,${code}` } }))

const paired = { connected: false, status: "reconnecting", account: { phoneNumber: "+998901112233" } }
const connected = { connected: true, status: "connected", account: { phoneNumber: "+998901112233" } }
const unpaired = { connected: false, status: "disconnected", account: null }

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })
const flush = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms))
const renderCard = () =>
  render(
    <ConfirmProvider>
      <WhatsAppWebSettings />
    </ConfirmProvider>
  )

describe("WhatsAppWebSettings", () => {
  let status: unknown
  let qr: unknown

  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    qr = {}
    vi.stubGlobal("fetch", vi.fn(async (url: string) => json(url.endsWith("/status") ? status : qr)))
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it("follows a paired phone that comes back online while the page is open", async () => {
    status = paired
    renderCard()
    await flush()
    expect(screen.getByText("Qayta ulanmoqda...")).toBeInTheDocument()

    status = connected
    await flush(3000)

    expect(screen.getByText("Online")).toBeInTheDocument()
    expect(screen.getByText("+998901112233")).toBeInTheDocument()
    const calls = vi.mocked(fetch).mock.calls.length
    await flush(9000)
    expect(fetch).toHaveBeenCalledTimes(calls)
  })

  it("offers no new pairing when only an administrator may connect, but keeps a paired phone manageable", async () => {
    const connectBlockReason = "Messengerlarni administrator ulaydi."
    status = { ...unpaired, connectBlockReason }
    renderCard()
    await flush()
    expect(screen.getByText(connectBlockReason)).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Ulash" })).not.toBeInTheDocument()

    cleanup()
    status = { ...paired, connectBlockReason }
    renderCard()
    await flush()
    expect(screen.queryByText(connectBlockReason)).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Qayta ulash" })).toBeEnabled()
    expect(screen.getByRole("button", { name: "Uzish" })).toBeEnabled()
  })

  it("does not reopen the QR dialog that was closed while connecting", async () => {
    status = unpaired
    let respond: (response: Response) => void = () => {}
    vi.mocked(fetchWithCsrf).mockReturnValue(new Promise((resolve) => (respond = resolve)))
    renderCard()
    await flush()

    fireEvent.click(screen.getByRole("button", { name: "Ulash" }))
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()

    respond(json({ resumed: false }))
    await flush()

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("replaces the QR code WhatsApp has renewed and says when pairing expired", async () => {
    status = unpaired
    qr = { status: "qr_ready", qrCode: "first" }
    vi.mocked(fetchWithCsrf).mockResolvedValue(json({ resumed: false }))
    renderCard()
    await flush()

    fireEvent.click(screen.getByRole("button", { name: "Ulash" }))
    status = { connected: false, status: "qr_ready", qrCode: "first", account: {} }
    await flush(1000)
    expect(screen.getByAltText("WhatsApp QR")).toHaveAttribute("src", expect.stringContaining("first"))

    status = { connected: false, status: "qr_ready", qrCode: "second", account: {} }
    await flush(3000)
    expect(screen.getByAltText("WhatsApp QR")).toHaveAttribute("src", expect.stringContaining("second"))

    status = unpaired
    await flush(3000)
    expect(screen.queryByAltText("WhatsApp QR")).not.toBeInTheDocument()
    expect(screen.getByRole("alert")).toHaveTextContent("QR muddati tugadi, yangilang")
  })

  it.each([
    ["no QR code arrives", {}, 61_000],
    ["the server gives up before the first QR code", { status: "disconnected", qrCode: null }, 1000],
  ])("stops waiting and shows an error when %s", async (_case, qrResponse, waitMs) => {
    status = { connected: false, status: "connecting", account: {} }
    qr = qrResponse
    vi.mocked(fetchWithCsrf).mockResolvedValue(json({ resumed: false }))
    renderCard()
    await flush()

    fireEvent.click(screen.getByRole("button", { name: "Ulash" }))
    await flush(waitMs)

    expect(screen.getByRole("alert")).toHaveTextContent("QR kod olinmadi, qayta urinib ko'ring")
    expect(screen.getByRole("button", { name: "Yangilash" })).toBeEnabled()
  })

  it("asks before disconnecting and reports a failed disconnect", async () => {
    status = connected
    vi.mocked(fetchWithCsrf).mockResolvedValue(new Response("{}", { status: 400 }))
    renderCard()
    await flush()

    fireEvent.click(screen.getByRole("button", { name: "Uzish" }))
    fireEvent.click(screen.getByRole("button", { name: "Bekor qilish" }))
    await flush()
    expect(fetchWithCsrf).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole("button", { name: "Uzish" }))
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Uzish" }))
    await flush()
    expect(fetchWithCsrf).toHaveBeenCalledWith("/api/integrations/whatsapp-web/disconnect", { method: "POST" })
    expect(toast.error).toHaveBeenCalled()
    expect(screen.getByText("Online")).toBeInTheDocument()
  })

  it("warns when the WhatsApp service is down", async () => {
    status = { connected: false, status: "service_unavailable", account: { phoneNumber: "+998901112233" } }
    renderCard()
    await flush()

    expect(screen.getByText("Xizmat ishlamayapti")).toBeInTheDocument()
    expect(screen.getByText("Offline")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Uzish" })).toBeInTheDocument()
  })
})
