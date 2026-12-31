import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({
  usePathname: () => "/settings",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams("tab=integrations"),
}))
vi.mock("@/lib/client/hooks/use-workspace-settings", () => ({
  useWorkspaceSettings: () => ({ isEnabled: () => false, isLoading: false }),
}))
vi.mock("@/components/settings/TelegramSettings", () => ({ default: () => <p>telegram</p> }))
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

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it.each([
  ["admin", false, 1, 1],
  ["manager", true, 0, 1],
  ["manager", false, 0, 0],
])("shows the admin channels by role: %s, platform admin %s", async (role, isAdmin, count, httpsmsCount) => {
  const bodies: Record<string, object> = {
    "/api/settings/workspace": { workspace: { structureMode: "FLAT" } },
    // Email, SIP va Utel uchun platforma admini bo'lish yetmaydi: shu ish maydonidagi rol hal qiladi
    "/api/me": { user: { name: "Ali", isAdmin }, membership: { role, workspaceId: "ws-1" } },
    "/api/me/permissions": { permissions: { settings: { view: true }, inbox: { view: true } } },
  }
  vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json(bodies[url] ?? {})))

  render(<SettingsPage />)
  await screen.findByText("telegram")

  for (const text of ["email Ali", "sip Ali", "utel"]) expect(screen.queryAllByText(text)).toHaveLength(count)
  expect(screen.queryAllByText("httpsms")).toHaveLength(httpsmsCount)
})
