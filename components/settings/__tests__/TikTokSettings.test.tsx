import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import "@testing-library/jest-dom"

import { TikTokSettings } from "@/components/settings/TikTokSettings"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"

const confirmAsync = vi.hoisted(() => vi.fn())

vi.mock("@/lib/client/fetch-with-csrf", () => ({ fetchWithCsrf: vi.fn() }))
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirmDialog: () => ({ confirmAsync }) }))

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })
const working = { id: "new", name: "TikTok Business new", status: "connected", createdAt: "2026-12-29" }
const broken = { id: "old", name: "TikTok Business old", status: "error", createdAt: "2026-12-01" }

let accounts: Array<typeof working>

beforeEach(() => {
  confirmAsync.mockReset().mockResolvedValue(true)
  vi.stubGlobal("fetch", vi.fn(async () => json({ accounts, configured: { business: true } })))
  vi.mocked(fetchWithCsrf).mockReset().mockImplementation(async () => {
    accounts = accounts.filter((account) => account.id !== "old")
    return json({ ok: true })
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it("lets the admin remove a broken account while another one works", async () => {
  accounts = [working, broken]
  render(<TikTokSettings />)

  fireEvent.click(await screen.findByRole("button", { name: "Uzish: TikTok Business old" }))

  await waitFor(() => expect(screen.queryByText(/ruxsat tugagan/)).not.toBeInTheDocument())
  expect(fetchWithCsrf).toHaveBeenCalledWith("/api/integrations/tiktok/status?id=old", { method: "DELETE" })
  expect(screen.getByText("Online")).toBeInTheDocument()
})

it("keeps the account when the admin cancels the confirmation", async () => {
  accounts = [working, broken]
  confirmAsync.mockResolvedValue(false)
  render(<TikTokSettings />)

  fireEvent.click(await screen.findByRole("button", { name: "Uzish: TikTok Business old" }))

  await waitFor(() => expect(confirmAsync).toHaveBeenCalledTimes(1))
  expect(fetchWithCsrf).not.toHaveBeenCalled()
})

it("lists a second working account, for example one that another admin connected", async () => {
  accounts = [working, { ...working, id: "old", name: "TikTok Business second" }]
  render(<TikTokSettings />)

  fireEvent.click(await screen.findByRole("button", { name: "Uzish: TikTok Business second" }))

  await waitFor(() => expect(screen.queryByText("TikTok Business second")).not.toBeInTheDocument())
})

it("offers to reconnect when the only account is broken", async () => {
  accounts = [broken]
  render(<TikTokSettings />)

  expect(await screen.findByRole("button", { name: "Qayta ulash" })).toBeEnabled()
  expect(screen.getAllByRole("button", { name: /Uzish/ })).toHaveLength(1)
})

it("shows no connect or remove button to someone who may only look", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => json({ accounts: [broken, { ...broken, id: "older" }], configured: { business: true }, canManage: false })))
  render(<TikTokSettings />)

  expect(await screen.findByText("TikTok'ni administrator ulaydi.")).toBeInTheDocument()
  expect(screen.queryByRole("button")).not.toBeInTheDocument()
})
