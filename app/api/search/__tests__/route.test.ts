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
const buildGlobalSearchOwnerScope = vi.fn(async (_auth: SearchAuthContext) => ownerScope)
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
    expect(buildGlobalSearchOwnerScope).toHaveBeenCalledWith(currentAuth)
  })

  it("opens every section to a user with all view permissions", async () => {
    hasResourceActionForAuth.mockResolvedValue(true)
    canViewAnalyticsForAuth.mockResolvedValue(true)
    const { GET } = await import("@/app/api/search/route")

    await GET(new NextRequest("http://localhost:3000/api/search?q=ali"))

    expect(globalSearch).toHaveBeenCalledWith("ws_1", "ali", 10, {
      contacts: true,
      deals: true,
      tasks: true,
      leads: true,
      navigationIds: [
        "nav-dashboard",
        "nav-deals",
        "nav-contacts",
        "nav-leads",
        "nav-inbox",
        "nav-tasks",
        "nav-settings",
        "nav-analytics",
      ],
      ownerIds: ownerScope,
    })
  })

  it("leaves only the dashboard to a user without view permissions", async () => {
    hasResourceActionForAuth.mockResolvedValue(false)
    const { GET } = await import("@/app/api/search/route")

    await GET(new NextRequest("http://localhost:3000/api/search?q=ali"))

    expect(globalSearch).toHaveBeenCalledWith("ws_1", "ali", 10, {
      contacts: false,
      deals: false,
      tasks: false,
      leads: false,
      navigationIds: ["nav-dashboard"],
      ownerIds: ownerScope,
    })
  })

  it.each([
    ["", "", 10],
    ["?q=ali&limit=", "ali", 10],
    ["?q=ali&limit=abc", "ali", 10],
    ["?q=ali&limit=0", "ali", 1],
    ["?q=ali&limit=-3", "ali", 1],
    ["?q=ali&limit=50", "ali", 50],
    ["?q=ali&limit=51", "ali", 50],
  ])("reads %j as query %j with limit %i", async (search, query, limit) => {
    const { GET } = await import("@/app/api/search/route")

    await GET(new NextRequest(`http://localhost:3000/api/search${search}`))

    expect(globalSearch).toHaveBeenCalledWith("ws_1", query, limit, expect.anything())
  })

  it("hides the reason of a failed search", async () => {
    const failure = new Error("relation secret_table does not exist")
    globalSearch.mockRejectedValue(failure)
    const { logger } = await import("@/lib/server/logger")
    const { GET } = await import("@/app/api/search/route")

    const response = await GET(new NextRequest("http://localhost:3000/api/search?q=ali"))

    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: "Internal server error" })
    expect(logger.error).toHaveBeenCalledWith({ err: failure }, "Search error")
  })
})
