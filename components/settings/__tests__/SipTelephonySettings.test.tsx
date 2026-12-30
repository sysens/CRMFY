import { afterEach, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import "@testing-library/jest-dom"

import { SipTelephonySettings } from "@/components/settings/SipTelephonySettings"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"

vi.mock("@/lib/client/fetch-with-csrf", () => ({ fetchWithCsrf: vi.fn() }))
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirmDialog: () => ({ confirmAsync: vi.fn() }) }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it("shows a ready-to-paste Sipuni webhook URL with the saved account ID and secret", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async (url: string) =>
        new Response(JSON.stringify(url === "/api/me" ? { membership: { role: "admin" } } : { accounts: [] }))
    )
  )
  vi.mocked(fetchWithCsrf).mockResolvedValue(new Response(JSON.stringify({ account: { id: "acc-1" } })))

  render(<SipTelephonySettings />)
  fireEvent.click(await screen.findByRole("button", { name: "Ulash" }))
  const type = (label: RegExp, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
  type(/^Telefon raqam/, "+998901234567")
  type(/^Sipuni user ID/, "42")
  type(/^Sipuni secret/, "test")
  type(/\(sipnumber\)/, "101")
  type(/^Webhook secret/, "a&b secret")
  fireEvent.click(screen.getByRole("button", { name: "Ulash" }))

  const field = await screen.findByLabelText<HTMLInputElement>("Webhook URL")
  const url = new URL(field.value)
  expect(url.origin).toBe(window.location.origin)
  expect(url.pathname).toBe("/api/public/telephony/sipuni/webhook")
  expect(url.searchParams.get("accountId")).toBe("acc-1")
  expect(url.searchParams.get("secret")).toBe("a&b secret")
  expect(screen.getByRole("button", { name: "Webhook URL: nusxa olish" })).toBeEnabled()
})

it("loads the status once and never leaves the webhook secret empty in the open form", async () => {
  const fetchMock = vi.fn(
    async (url: string) =>
      new Response(JSON.stringify(url === "/api/me" ? { membership: { role: "admin" } } : { accounts: [] }))
  )
  vi.stubGlobal("fetch", fetchMock)

  render(<SipTelephonySettings />)
  fireEvent.click(await screen.findByRole("button", { name: "Ulash" }))
  const secret = screen.getByLabelText<HTMLInputElement>(/^Webhook secret/)
  expect(secret.value).toMatch(/^[0-9a-f]{48}$/)
  fireEvent.change(secret, { target: { value: "" } })
  expect(secret.value).toMatch(/^[0-9a-f]{48}$/)
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(["/api/me", "/api/integrations/sip/status"])
})

it("explains a rejected connection inside the open form", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async (url: string) =>
        new Response(JSON.stringify(url === "/api/me" ? { membership: { role: "admin" } } : { accounts: [] }))
    )
  )
  let respond!: (response: Response) => void
  vi.mocked(fetchWithCsrf).mockReturnValue(new Promise((resolve) => (respond = resolve)))

  render(<SipTelephonySettings />)
  fireEvent.click(await screen.findByRole("button", { name: "Ulash" }))
  for (const [label, value] of [
    [/^Telefon raqam/, "+998901234567"],
    [/^Sipuni user ID/, "42"],
    [/^Sipuni secret/, "test"],
    [/\(sipnumber\)/, "101"],
  ] as const) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
  }
  fireEvent.click(screen.getByRole("button", { name: "Ulash" }))
  // Javob kelguncha Esc oynani yopsa, xato ko'rinmay qoladi
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })
  respond(new Response(JSON.stringify({ error: "Sipuni secret: kamida 8 ta belgi kiriting" }), { status: 400 }))

  const alert = await screen.findByRole("alert")
  expect(alert).toHaveTextContent("Sipuni secret: kamida 8 ta belgi kiriting")
  expect(screen.getByRole("dialog")).toContainElement(alert)
})
