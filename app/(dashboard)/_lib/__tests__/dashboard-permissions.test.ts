import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  sid: undefined as string | undefined,
  headers: new Headers(),
  auth: null as object | null,
  hasPermission: vi.fn(),
}))

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => (mocks.sid ? { value: mocks.sid } : undefined) }),
  headers: async () => mocks.headers,
}))
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`)
  },
}))
vi.mock("@/lib/server/auth", () => ({ SESSION_COOKIE_NAME: "sid", getAuthBySessionId: async () => mocks.auth }))
vi.mock("@/lib/server/auth/request-context", () => ({ extractRequestContext: () => ({}) }))
vi.mock("@/lib/server/permissions", () => ({
  hasPermissionForAuth: mocks.hasPermission,
  hasResourceActionForAuth: vi.fn(),
}))
vi.mock("@/lib/server/workspace-settings", () => ({ isWorkspaceModuleEnabled: vi.fn() }))

import AuditLayout from "../../admin/audit/layout"
import WorkspaceAdminPage from "../../admin/page"
import TrashLayout from "../../admin/trash/layout"
import WebhooksLayout from "../../admin/webhooks/layout"
import { canOpenDashboardResource, isDashboardAdmin, PermissionDeniedCard } from "../dashboard-permissions"

describe("dashboard page guard", () => {
  beforeEach(() => {
    mocks.sid = undefined
    mocks.auth = null
    mocks.headers = new Headers({ "x-return-url": "/deals?id=d-1&view=list" })
  })

  it("keeps the opened address when the session is missing or expired", async () => {
    const target = "redirect:/login?returnUrl=%2Fdeals%3Fid%3Dd-1%26view%3Dlist"
    await expect(canOpenDashboardResource("deals")).rejects.toThrow(target)

    mocks.sid = "expired"
    await expect(canOpenDashboardResource("deals")).rejects.toThrow(target)
  })

  it.each([
    [false, "operator", false],
    [false, "admin", true],
    [true, null, true],
  ])("admin pages: root admin %s, role %s -> %s", async (isAdmin, role, expected) => {
    mocks.sid = "sid-1"
    mocks.auth = { user: { isAdmin }, workspace: { id: "ws-1" }, membership: role ? { role } : null }

    await expect(isDashboardAdmin()).resolves.toBe(expected)
  })

  it.each([
    ["a workspace admin", false, "admin", true, ["admin", "audit", "trash", "webhooks"]],
    ["a platform admin who is only a member", true, "custom", false, []],
    ["a custom role that may manage the workspace", false, "custom", true, ["webhooks"]],
  ])("opens to %s only the pages whose API serves them", async (_who, isAdmin, role, canManage, expected) => {
    mocks.sid = "sid-1"
    mocks.auth = { user: { isAdmin }, workspace: { id: "ws-1" }, membership: { role } }
    mocks.hasPermission.mockImplementation(async (_auth, permission) => permission === "workspace:manage" && canManage)

    const children = "page"
    const pages = {
      admin: await WorkspaceAdminPage(),
      audit: await AuditLayout({ children }),
      trash: await TrashLayout({ children }),
      webhooks: await WebhooksLayout({ children }),
    }
    const isDenied = (page: unknown) => (page as { type?: unknown }).type === PermissionDeniedCard

    expect(Object.entries(pages).filter(([, page]) => !isDenied(page)).map(([name]) => name)).toEqual(expected)
  })
})
