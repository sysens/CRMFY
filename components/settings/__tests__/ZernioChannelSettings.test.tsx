import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import "@testing-library/jest-dom"

import { FacebookSettings } from "@/components/settings/FacebookSettings"
import { InstagramSettings } from "@/components/settings/InstagramSettings"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"

const confirmAsync = vi.hoisted(() => vi.fn())

vi.mock("@/lib/client/fetch-with-csrf", () => ({ fetchWithCsrf: vi.fn() }))
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirmDialog: () => ({ confirmAsync }) }))

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })
let status: string
let canManage: boolean | undefined

describe.each([
  ["instagram", InstagramSettings],
  ["facebook", FacebookSettings],
])("%s ulanish kartasi", (platform, Settings) => {
  beforeEach(() => {
    canManage = undefined
    confirmAsync.mockReset()
    vi.mocked(fetchWithCsrf).mockReset().mockImplementation(async () => json({ success: true }))
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        json({ hasApiKey: true, canManage, account: { id: "ca-1", name: "Kanal", status, createdAt: "2026-12-29" } })
      )
    )
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it("saqlangan API kalitni ulashdan oldin almashtirish mumkin", async () => {
    status = "api_key_saved"
    render(<Settings />)

    fireEvent.click(await screen.findByRole("button", { name: "Kalitni almashtirish" }))
    fireEvent.change(await screen.findByPlaceholderText("zrn_..."), { target: { value: "zrn_new_key_123" } })
    fireEvent.click(screen.getByRole("button", { name: "Saqlash" }))

    await waitFor(() => expect(fetchWithCsrf).toHaveBeenCalledTimes(1))
    expect(JSON.parse(String(vi.mocked(fetchWithCsrf).mock.calls[0]?.[1]?.body))).toEqual({
      step: "save_api_key",
      apiKey: "zrn_new_key_123",
      platform,
    })
  })

  it.each(["api_key_saved", "connected", "error"])("huquqi yo'q xodimga tugma ko'rsatmaydi: %s", async (current) => {
    status = current
    canManage = false
    render(<Settings />)

    if (current === "connected") expect(await screen.findByText("Online")).toBeInTheDocument()
    else expect(await screen.findByText(/administrator ulaydi/)).toBeInTheDocument()
    expect(screen.queryByRole("button")).toBeNull()
  })

  it("tasdiqlanmaguncha uzilmaydi", async () => {
    status = "connected"
    confirmAsync.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    render(<Settings />)
    const disconnect = await screen.findByRole("button", { name: "Uzish" })

    fireEvent.click(disconnect)
    await waitFor(() => expect(confirmAsync).toHaveBeenCalledTimes(1))
    expect(fetchWithCsrf).not.toHaveBeenCalled()

    fireEvent.click(disconnect)
    await waitFor(() =>
      expect(fetchWithCsrf).toHaveBeenCalledWith(`/api/integrations/zernio/status?platform=${platform}`, {
        method: "DELETE",
      })
    )
  })
})
