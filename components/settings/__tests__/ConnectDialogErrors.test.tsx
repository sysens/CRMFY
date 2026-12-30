import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import "@testing-library/jest-dom"

import { EmailSmtpSettings } from "@/components/settings/EmailSmtpSettings"
import { HttpsmsSettings } from "@/components/settings/HttpsmsSettings"
import { InstagramSettings } from "@/components/settings/InstagramSettings"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))

vi.mock("sileo", () => ({ sileo: toast }))
vi.mock("@/lib/client/fetch-with-csrf", () => ({ fetchWithCsrf: vi.fn() }))
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirmDialog: () => ({ confirmAsync: async () => true }) }))

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      json(url === "/api/me" ? { user: { name: "Ali", isAdmin: true }, membership: { role: "admin" } } : { accounts: [] })
    )
  )
  vi.mocked(fetchWithCsrf).mockImplementation(async () => json({ error: "Kiritilgan ma'lumot noto'g'ri" }, 400))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.history.replaceState({}, "", "/")
})

async function openDialog() {
  fireEvent.click(await screen.findByRole("button", { name: "Ulash" }))
  return within(await screen.findByRole("dialog"))
}

async function submitAndReopen(fields: Record<string, string>) {
  let dialog = await openDialog()
  for (const [label, value] of Object.entries(fields)) {
    fireEvent.change(dialog.getByLabelText(label), { target: { value } })
  }
  fireEvent.click(dialog.getByRole("button", { name: "Ulash" }))

  expect(await dialog.findByRole("alert")).toHaveTextContent("Kiritilgan ma'lumot noto'g'ri")

  fireEvent.click(dialog.getByRole("button", { name: "Bekor qilish" }))
  dialog = await openDialog()
  expect(dialog.queryByRole("alert")).not.toBeInTheDocument()
}

it("shows the httpSMS connect error inside the dialog and clears it on close", async () => {
  render(<HttpsmsSettings />)
  await submitAndReopen({ "Telefon raqamingiz": "+998901234567", "httpSMS API Key": "uk_1234567890" })
})

it("shows the email connect error inside the dialog and clears it on close", async () => {
  render(<EmailSmtpSettings />)
  await submitAndReopen({
    "From email": "info@markaz.uz",
    "SMTP host": "smtp.markaz.uz",
    "SMTP username": "info",
    "SMTP password / app password": "secret",
  })
})

it("shows the whole reason of a failed Instagram connection and offers to reconnect", async () => {
  window.history.replaceState({}, "", "/settings?tab=integrations&zernio=error&platform=instagram&message=Limit%20tugagan")
  vi.stubGlobal("fetch", vi.fn(async () => json({ account: { id: "1", name: "x", status: "error" }, hasApiKey: true })))
  render(<InstagramSettings />)

  expect(await screen.findByRole("button", { name: "Qayta ulash" })).toBeEnabled()
  expect(screen.getByRole("button", { name: "Uzish" })).toBeEnabled()
  expect(toast.error).toHaveBeenCalledWith({ title: "Limit tugagan" })
  expect(window.location.search).toBe("?tab=integrations")
})
