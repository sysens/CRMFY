import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import "@testing-library/jest-dom"

import TelegramSettings from "@/components/settings/TelegramSettings"

vi.mock("@/lib/client/use-pusher", () => ({ usePusher: vi.fn() }))
vi.mock("@/lib/client/api", () => ({ getAuthToken: async () => "csrf" }))
vi.mock("@/lib/client/session-notifications", () => ({
  clearSessionNotification: vi.fn(),
  showSessionNotification: vi.fn(),
}))
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirmDialog: () => ({ confirmAsync: vi.fn() }) }))

const CONNECTION_ERROR = "Telegram xizmati javobi kechikdi. Qayta urinib ko'ring."

describe("TelegramSettings", () => {
  let status: { account: { id: string; status: string } | null; [key: string]: unknown }
  const posted: unknown[] = []

  beforeEach(() => {
    posted.length = 0
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method === "POST") posted.push(JSON.parse(String(init.body)))
        return Response.json(init?.method === "POST" ? { success: true } : status)
      })
    )
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it("shows a known account whose live check failed as offline, with the reason", async () => {
    status = {
      account: { id: "tg-1", status: "active" },
      connectedUser: { id: "7", firstName: "Ali" },
      isOnline: false,
      connectionError: CONNECTION_ERROR,
    }
    render(<TelegramSettings workspaceId="ws-1" />)

    expect(await screen.findByText(CONNECTION_ERROR)).toBeInTheDocument()
    expect(screen.getByText("Offline")).toBeInTheDocument()
  })

  it.each(["session_revoked", "auth_key_duplicated"])("goes back to the phone step on %s", async (reason) => {
    status = { account: { id: "tg-1", status: "active" }, isOnline: true }
    render(<TelegramSettings workspaceId="ws-1" />)
    await screen.findByText("Online")

    // The listener is attached by an effect that may run just after "Online" appears.
    await waitFor(() => {
      act(() => {
        window.dispatchEvent(
          new CustomEvent("telegram.session_terminated", { detail: { channelAccountId: "tg-1", reason } })
        )
      })
      expect(screen.getByPlaceholderText("+998901234567")).toBeInTheDocument()
    })
  })

  it("says why a personal account cannot be connected instead of asking for a phone", async () => {
    status = { account: null, connectBlockReason: "Messengerlarni administrator ulaydi." }
    render(<TelegramSettings workspaceId="ws-1" />)

    expect(await screen.findByText("Messengerlarni administrator ulaydi.")).toBeInTheDocument()
    expect(screen.queryByPlaceholderText("+998901234567")).toBeNull()
    expect(screen.queryByRole("button", { name: "Ulash" })).toBeNull()
  })

  it("sends the 2FA password as typed", async () => {
    status = { account: { id: "tg-1", status: "pending_2fa" } }
    render(<TelegramSettings workspaceId="ws-1" />)

    fireEvent.change(await screen.findByPlaceholderText("Parol"), { target: { value: " secret " } })
    fireEvent.click(screen.getByRole("button", { name: "Tasdiqlash" }))

    await vi.waitFor(() =>
      expect(posted).toEqual([{ step: "verify_2fa", channelAccountId: "tg-1", password: " secret " }])
    )
  })

  it("shows a refused request in Uzbek", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Forbidden" }, { status: 403 })))
    render(<TelegramSettings workspaceId="ws-1" />)

    expect(await screen.findByText("Sizda bu amalni bajarish huquqi yo'q.")).toBeInTheDocument()
  })

  it("drops the old error and loads again when the workspace changes", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ error: "Eski xato" }, { status: 500 }))
    status = { account: { id: "tg-2", status: "active" }, isOnline: true }
    const { rerender } = render(<TelegramSettings workspaceId="ws-1" />)
    await screen.findByText("Eski xato")

    rerender(<TelegramSettings workspaceId="ws-2" />)
    expect(screen.queryByText("Eski xato")).not.toBeInTheDocument()
    expect(await screen.findByText("Online")).toBeInTheDocument()
  })

  it("cancels the login on the server too", async () => {
    status = { account: { id: "tg-1", status: "pending_code" } }
    render(<TelegramSettings workspaceId="ws-1" />)

    fireEvent.click(await screen.findByRole("button", { name: "Bekor qilish" }))

    expect(await screen.findByPlaceholderText("+998901234567")).toBeInTheDocument()
    expect(posted).toEqual([{ step: "cancel", channelAccountId: "tg-1" }])
  })
})
