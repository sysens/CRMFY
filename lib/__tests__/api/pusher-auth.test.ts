import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const getAuth = vi.fn()
const hasPermissionForAuth = vi.fn()
const hasResourceActionForAuth = vi.fn()
const authorizeChannel = vi.fn()

vi.mock("@/lib/server/auth", () => ({
  getAuth,
}))

vi.mock("@/lib/server/permissions", () => ({
  hasPermissionForAuth,
  hasResourceActionForAuth,
}))

vi.mock("@/lib/server/pusher", () => ({
  getPusherServer: vi.fn(() => ({
    authorizeChannel,
  })),
}))

vi.mock("@/lib/server/logger", () => ({
  logger: {
    warn: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
  },
}))

function buildRequest(channelName: string): NextRequest {
  const formData = new FormData()
  formData.set("socket_id", "123.456")
  formData.set("channel_name", channelName)

  return new NextRequest("http://localhost:3000/api/pusher/auth", {
    method: "POST",
    body: formData,
  })
}

describe("POST /api/pusher/auth", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getAuth.mockResolvedValue({
      user: { id: "user-1", name: "User One", email: "user@example.com" },
      workspace: { id: "ws-1" },
      membership: { role: "custom" },
    })
    authorizeChannel.mockReturnValue({ auth: "ok" })
    hasResourceActionForAuth.mockResolvedValue(false)
  })

  it("allows private user channels without workspace-wide permissions", async () => {
    hasPermissionForAuth.mockResolvedValue(false)
    const { POST } = await import("@/app/api/pusher/auth/route")

    const response = await POST(buildRequest("private-user-user-1"))

    expect(response.status).toBe(200)
    expect(authorizeChannel).toHaveBeenCalledWith(
      "123.456",
      "private-user-user-1",
      expect.objectContaining({ user_id: "user-1" })
    )
  })

  it("forbids workspace channel subscriptions for limited users", async () => {
    hasPermissionForAuth.mockResolvedValue(false)
    const { POST } = await import("@/app/api/pusher/auth/route")

    const response = await POST(buildRequest("private-workspace-ws-1-inbox"))

    expect(response.status).toBe(403)
    expect(authorizeChannel).not.toHaveBeenCalled()
  })

  it("allows scoped workspace channel when user has the matching module permission", async () => {
    hasPermissionForAuth.mockImplementation(async (auth, permission: string) => permission === "inbox:view_all")
    const { POST } = await import("@/app/api/pusher/auth/route")

    const response = await POST(buildRequest("private-workspace-ws-1-inbox"))

    expect(response.status).toBe(200)
    expect(authorizeChannel).toHaveBeenCalled()
  })

  it("allows lead workspace channel for users with lead view permission", async () => {
    hasPermissionForAuth.mockResolvedValue(false)
    hasResourceActionForAuth.mockImplementation(async (_auth, resource: string, action: string) =>
      resource === "leads" && action === "view"
    )
    const { POST } = await import("@/app/api/pusher/auth/route")

    const response = await POST(buildRequest("private-workspace-ws-1-leads"))

    expect(response.status).toBe(200)
    expect(authorizeChannel).toHaveBeenCalled()
  })

  it("forbids notifications workspace scope without workspace:manage", async () => {
    hasPermissionForAuth.mockResolvedValue(false)
    const { POST } = await import("@/app/api/pusher/auth/route")

    const response = await POST(buildRequest("private-workspace-ws-1-notifications"))

    expect(response.status).toBe(403)
    expect(authorizeChannel).not.toHaveBeenCalled()
  })

  it("allows notifications workspace scope for workspace managers", async () => {
    hasPermissionForAuth.mockImplementation(async (_auth, permission: string) => permission === "workspace:manage")
    const { POST } = await import("@/app/api/pusher/auth/route")

    const response = await POST(buildRequest("private-workspace-ws-1-notifications"))

    expect(response.status).toBe(200)
    expect(authorizeChannel).toHaveBeenCalled()
  })

  it.each([
    { name: "a JSON body", body: JSON.stringify({ socket_id: "123.456" }) },
    { name: "an empty body", body: undefined },
    { name: "a wrong socket id", body: new URLSearchParams({ socket_id: "abc", channel_name: "private-user-user-1" }) },
  ])("answers 400 to $name", async ({ body }) => {
    const { POST } = await import("@/app/api/pusher/auth/route")

    const response = await POST(new NextRequest("http://localhost:3000/api/pusher/auth", { method: "POST", body }))

    expect(response.status).toBe(400)
    expect(authorizeChannel).not.toHaveBeenCalled()
  })

  it("forbids the legacy shared workspace channel", async () => {
    hasPermissionForAuth.mockResolvedValue(true)
    const { POST } = await import("@/app/api/pusher/auth/route")

    const response = await POST(buildRequest("private-workspace-ws-1"))

    expect(response.status).toBe(403)
    expect(authorizeChannel).not.toHaveBeenCalled()
  })
})
