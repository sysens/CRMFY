import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ getAuthBySessionId: vi.fn() }))

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => ({ value: "session-1" }) }),
  headers: async () => new Headers({ "x-return-url": "/docs" }),
}))
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`)
  },
}))
vi.mock("@/lib/server/auth", () => ({ SESSION_COOKIE_NAME: "sid", getAuthBySessionId: mocks.getAuthBySessionId }))
vi.mock("@/lib/server/permissions", () => ({ hasResourceActionForAuth: vi.fn() }))
vi.mock("@/lib/server/workspace-settings", () => ({ isWorkspaceModuleEnabled: vi.fn() }))
vi.mock("@/components/docs/DocsPageClient", () => ({ DocsPageClient: () => null }))

import DocsPage from "../page"

const authFor = (role: string, isAdmin = false) => ({ user: { isAdmin }, workspace: { id: "ws-1" }, membership: { role } })

describe("/docs", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("umumiy sessiya tekshiruvidan o'tgan adminni kiritadi, qolganlarni qaytaradi", async () => {
    mocks.getAuthBySessionId.mockResolvedValue(authFor("admin"))
    await expect(DocsPage()).resolves.toBeTruthy()

    mocks.getAuthBySessionId.mockResolvedValue(authFor("agent"))
    await expect(DocsPage()).rejects.toThrow("redirect:/dashboard")

    mocks.getAuthBySessionId.mockResolvedValue(null)
    await expect(DocsPage()).rejects.toThrow("redirect:/login?returnUrl=%2Fdocs")
  })
})
