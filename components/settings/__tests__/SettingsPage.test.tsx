import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"

const push = vi.hoisted(() => vi.fn())
vi.mock("next/navigation", () => ({
  usePathname: () => "/settings",
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams("tab=integrations"),
}))
vi.mock("@/lib/client/hooks/use-workspace-settings", () => ({
  useWorkspaceSettings: () => ({ isEnabled: () => false, isLoading: false }),
}))
vi.mock("@/components/settings/TelegramSettings", async () => {
  const { useState } = await import("react")
  const { useUnsavedChanges } = await import("@/components/settings/unsaved-changes")
  return {
    default: function TelegramStub() {
      const [phone, setPhone] = useState("")
      useUnsavedChanges(phone !== "")
      return <label>telegram<input value={phone} onChange={(event) => setPhone(event.target.value)} /></label>
    },
  }
})
vi.mock("@/components/settings/WhatsAppSettings", () => ({ default: () => null }))
vi.mock("@/components/settings/WhatsAppWebSettings", () => ({ WhatsAppWebSettings: () => null }))
vi.mock("@/components/settings/InstagramSettings", () => ({ InstagramSettings: () => null }))
vi.mock("@/components/settings/FacebookSettings", () => ({ FacebookSettings: () => null }))
vi.mock("@/components/settings/TikTokSettings", () => ({ TikTokSettings: () => null }))
vi.mock("@/components/settings/HttpsmsSettings", () => ({ HttpsmsSettings: () => <p>httpsms</p> }))
vi.mock("@/components/settings/EmailSmtpSettings", () => ({
  EmailSmtpSettings: ({ adminName }: { adminName?: string }) => <p>{`email ${adminName}`}</p>,
}))
vi.mock("@/components/settings/SipTelephonySettings", () => ({
  SipTelephonySettings: ({ adminName }: { adminName?: string }) => <p>{`sip ${adminName}`}</p>,
}))
vi.mock("@/components/settings/UtelSettings", () => ({ UtelSettings: () => <p>utel</p> }))

import SettingsPage from "@/components/settings/SettingsPage"
import { ConfirmProvider } from "@/components/ui/confirm-dialog"

function renderPage({ role = "admin", isAdmin = false } = {}) {
  const bodies: Record<string, object> = {
    "/api/settings/workspace": { workspace: { structureMode: "FLAT" } },
    // Email, SIP va Utel uchun platforma admini bo'lish yetmaydi: shu ish maydonidagi rol hal qiladi
    "/api/me": { user: { name: "Ali", phone: "+998901112233", isAdmin }, membership: { role, workspaceId: "ws-1" } },
    "/api/me/permissions": { permissions: { settings: { view: true }, inbox: { view: true } } },
  }
  vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json(bodies[url] ?? {})))
  render(<ConfirmProvider><SettingsPage /></ConfirmProvider>)
  return screen.findByLabelText("telegram")
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  push.mockClear()
})

it.each([
  ["admin", false, 1, 1],
  ["manager", true, 0, 1],
  ["manager", false, 0, 0],
])("shows the admin channels by role: %s, platform admin %s", async (role, isAdmin, count, httpsmsCount) => {
  await renderPage({ role, isAdmin })

  for (const text of ["email Ali", "sip Ali", "utel"]) expect(screen.queryAllByText(text)).toHaveLength(count)
  expect(screen.queryAllByText("httpsms")).toHaveLength(httpsmsCount)
})

it("shows who is signed in and goes back to the list of sections", async () => {
  await renderPage()

  expect(await screen.findByText("+998901112233 • Admin")).toBeDefined()
  expect(screen.getByRole("button", { name: "Messengerlar" }).getAttribute("aria-current")).toBe("page")
  expect(screen.getByRole("heading", { name: "Messengerlar" })).toBeDefined()

  fireEvent.click(screen.getByRole("button", { name: "Sozlamalar ro'yxatiga qaytish" }))
  await waitFor(() => expect(push).toHaveBeenLastCalledWith("/settings", { scroll: false }))
})

it("asks before leaving a section with unsaved changes", async () => {
  const field = await renderPage()
  const openPipelines = () => fireEvent.click(screen.getByRole("button", { name: "Voronkalar" }))

  openPipelines()
  expect(push).toHaveBeenCalledTimes(1)

  fireEvent.change(field, { target: { value: "+998" } })
  openPipelines()
  fireEvent.click(await screen.findByRole("button", { name: "Qolish" }))
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())
  expect(push).toHaveBeenCalledTimes(1)
  expect((field as HTMLInputElement).value).toBe("+998")

  openPipelines()
  fireEvent.click(await screen.findByRole("button", { name: "O'tish" }))
  await waitFor(() => expect(push).toHaveBeenCalledTimes(2))
  expect(push).toHaveBeenLastCalledWith("/settings?tab=pipelines", { scroll: false })
})
