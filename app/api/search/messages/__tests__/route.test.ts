import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const getAuth = vi.fn()
const hasResourceActionForAuth = vi.fn()
const hasPermissionForAuth = vi.fn()
const findMany = vi.fn()

vi.mock("@/lib/server/auth", () => ({
  getAuth,
}))

vi.mock("@/lib/server/permissions", () => ({
  hasResourceActionForAuth,
  hasPermissionForAuth,
}))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    message: {
      findMany,
    },
  },
}))

describe("GET /api/search/messages", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getAuth.mockResolvedValue({
      workspace: { id: "ws_1" },
      user: { id: "user_1" },
      membership: { role: "custom" },
    })
    hasResourceActionForAuth.mockResolvedValue(true)
    hasPermissionForAuth.mockResolvedValue(false)
    findMany.mockResolvedValue([{ id: "msg_1" }])
  })

  it("forbids users without inbox view permission", async () => {
    hasResourceActionForAuth.mockResolvedValue(false)
    const { GET } = await import("@/app/api/search/messages/route")

    const response = await GET(
      new NextRequest("http://localhost:3000/api/search/messages?q=hello"),
    )

    expect(response.status).toBe(403)
    expect(findMany).not.toHaveBeenCalled()
  })

  it("restricts message search to the current user's accessible conversations", async () => {
    const { GET } = await import("@/app/api/search/messages/route")

    const response = await GET(
      new NextRequest("http://localhost:3000/api/search/messages?q=hello"),
    )

    expect(response.status).toBe(200)
    expect(findMany).toHaveBeenCalledTimes(1)
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          workspaceId: "ws_1",
          conversation: {
            OR: [
              { assignedUserId: "user_1" },
              {
                AND: [
                  { assignedUserId: null },
                  { channelAccount: { userId: "user_1" } },
                ],
              },
            ],
          },
        }),
      }),
    )
  })
})
