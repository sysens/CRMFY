import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

type SearchAuthContext = {
  workspace: { id: string }
  user: { id: string }
  membership: { role: string }
  member: { role: string }
}

let currentAuth: SearchAuthContext = {
  workspace: { id: "ws_1" },
  user: { id: "user_1" },
  membership: { role: "custom" },
  member: { role: "custom" },
}

const globalSearch = vi.fn()
const ownerScope = { contacts: "user_1", deals: "user_1", tasks: "user_1", leads: "user_1" }
const buildGlobalSearchOwnerScope = vi.fn(async () => ownerScope)
const hasResourceActionForAuth = vi.fn()
const canViewAnalyticsForAuth = vi.fn()

vi.mock("@/lib/server/api-handler", () => ({
  withAuth: (
    handler: (request: NextRequest, auth: SearchAuthContext) => Promise<Response>,
  ) => {
    return async (request: NextRequest) => handler(request, currentAuth)
  },
}))

vi.mock("@/lib/server/services/search.service", () => ({
  globalSearch,
  buildGlobalSearchOwnerScope,
}))

vi.mock("@/lib/server/permissions", () => ({
  hasResourceActionForAuth,
  canViewAnalyticsForAuth,
}))

vi.mock("@/lib/server/logger", () => ({
  logger: {
    error: vi.fn(),
  },
}))

describe("GET /api/search", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    currentAuth = {
      workspace: { id: "ws_1" },
      user: { id: "user_1" },
      membership: { role: "custom" },
      member: { role: "custom" },
    }
    globalSearch.mockResolvedValue({
      contacts: [],
      deals: [],
      tasks: [],
      leads: [],
      navigation: [],
    })
    hasResourceActionForAuth.mockImplementation(
      async (_auth: SearchAuthContext, resource: string, action: string) => {
        if (action !== "view") return false
        return resource === "contacts" || resource === "inbox"
      },
    )
    canViewAnalyticsForAuth.mockResolvedValue(false)
  })

  it("scopes global search to permitted resources and navigation items", async () => {
    const { GET } = await import("@/app/api/search/route")

    const response = await GET(
      new NextRequest("http://localhost:3000/api/search?q=ali&limit=12"),
    )

    expect(response.status).toBe(200)
    expect(globalSearch).toHaveBeenCalledWith("ws_1", "ali", 12, {
      contacts: true,
      deals: false,
      tasks: false,
      leads: false,
      navigationIds: ["nav-dashboard", "nav-contacts", "nav-inbox"],
      ownerIds: ownerScope,
    })
  })
})
