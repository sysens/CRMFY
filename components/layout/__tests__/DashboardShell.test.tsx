import { expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import "@testing-library/jest-dom"

const passThrough = vi.hoisted(() => ({ children }: { children?: React.ReactNode }) => children ?? null)

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/contacts" }))
vi.mock("swr", () => ({ default: () => ({ data: undefined, mutate: vi.fn() }) }))
vi.mock("@/components/layout/Sidebar", () => ({ Sidebar: () => null, useInboxUnread: () => 0 }))
vi.mock("@/components/theme-toggle", () => ({ ThemeToggle: () => null }))
vi.mock("@/components/layout/PresenceToggle", () => ({ PresenceToggle: () => null }))
vi.mock("@/components/layout/NotificationPopover", () => ({ NotificationPopover: () => null }))
vi.mock("@/components/layout/WorkspaceSwitcher", () => ({ WorkspaceSwitcher: () => null }))
vi.mock("@/components/IntegrationStatusAlerts", () => ({ IntegrationStatusAlerts: () => null }))
vi.mock("@/components/layout/AuthenticatedShapeGridBackground", () => ({ AuthenticatedShapeGridBackground: () => null }))
vi.mock("@/components/realtime-provider", () => ({
  RealtimeProvider: passThrough,
  getSafeNotificationLink: vi.fn(),
  useRealtime: () => ({ notifications: [], unreadCount: 0, markAllAsRead: vi.fn(), markAsRead: vi.fn() }),
}))
vi.mock("@/components/animate-ui/components/radix/sidebar", () => ({
  SidebarInset: passThrough,
  SidebarProvider: passThrough,
  SidebarTrigger: () => null,
}))

import { DashboardShell } from "@/components/layout/DashboardShell"

it("opens the Ctrl+K search on every dashboard page", () => {
  render(
    <DashboardShell
      user={{ id: "u1", email: "a@crmfy.test", name: null }}
      workspace={{ id: "ws1", name: "Markaz" }}
      defaultSidebarOpen={false}
    >
      <p>Sahifa</p>
    </DashboardShell>
  )

  fireEvent.keyDown(document.body, { key: "k", code: "KeyK", ctrlKey: true })
  expect(screen.getByRole("textbox", { name: "Qidirish" })).toBeInTheDocument()
  cleanup()
})

it("shows the saved profile name until the server sends a newer user", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ user: { id: "u1", email: "a@crmfy.test", name: "Vali" } })))
  const shell = (name: string) => (
    <DashboardShell
      user={{ id: "u1", email: "a@crmfy.test", name }}
      workspace={{ id: "ws1", name: "Markaz" }}
      defaultSidebarOpen={false}
    >
      <p>Sahifa</p>
    </DashboardShell>
  )
  const { rerender } = render(shell("Ali"))
  expect(screen.getByLabelText("Hisob: Ali")).toBeInTheDocument()

  window.dispatchEvent(new Event("crm:profile-updated"))
  expect(await screen.findByLabelText("Hisob: Vali")).toBeInTheDocument()

  rerender(shell("Karim"))
  expect(screen.getByLabelText("Hisob: Karim")).toBeInTheDocument()
  vi.unstubAllGlobals()
})
