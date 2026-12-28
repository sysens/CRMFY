import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const getAuth = vi.fn()
const hasResourceActionForAuth = vi.fn()
const hasPermissionForAuth = vi.fn()
const findMany = vi.fn()
const workspaceFindUnique = vi.fn()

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
    workspace: {
      findUnique: workspaceFindUnique,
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
    workspaceFindUnique.mockResolvedValue({ inboxRoutingMode: "per_user" })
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

  it("restricts message search with the unified conversation access scope", async () => {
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
            deletedAt: null,
            OR: [
              { assignedUserId: "user_1" },
              {
                AND: [
                  { assignedUserId: null },
                  {
                    channelAccount: {
                      OR: [
                        { userId: "user_1" },
                        { members: { some: { workspaceId: "ws_1", userId: "user_1" } } },
                      ],
                    },
                  },
                ],
              },
            ],
          },
        }),
      }),
    )
  })

  it("uses lead/contact ownership scope in centralized routing mode", async () => {
    workspaceFindUnique.mockResolvedValue({ inboxRoutingMode: "centralized" })
    const { GET } = await import("@/app/api/search/messages/route")

    await GET(new NextRequest("http://localhost:3000/api/search/messages?q=hello"))

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          conversation: {
            deletedAt: null,
            OR: [
              { assignedUserId: "user_1" },
              { lead: { ownerId: "user_1" } },
              { contact: { ownerId: "user_1" } },
            ],
          },
        }),
      }),
    )
  })

  it("never selects channel account secrets", async () => {
    hasPermissionForAuth.mockResolvedValue(true)
    const { GET } = await import("@/app/api/search/messages/route")

    await GET(new NextRequest("http://localhost:3000/api/search/messages?q=hello"))

    const args = findMany.mock.calls[0]?.[0] as {
      include?: unknown
      select: { conversation: { select: { channelAccount: { select: Record<string, boolean> } } } }
    }
    expect(args.include).toBeUndefined()
    expect(args.select.conversation.select.channelAccount.select).toEqual({
      id: true,
      name: true,
      provider: true,
    })
    expect(workspaceFindUnique).not.toHaveBeenCalled()
  })

  it("sanitizes tsquery operator characters instead of failing", async () => {
    hasPermissionForAuth.mockResolvedValue(true)
    const { GET } = await import("@/app/api/search/messages/route")

    const response = await GET(
      new NextRequest(
        `http://localhost:3000/api/search/messages?q=${encodeURIComponent("salom & (dunyo) | !x:*")}`,
      ),
    )

    expect(response.status).toBe(200)
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          text: { search: "salom & dunyo & x" },
        }),
      }),
    )
  })

  it("skips full-text search when only operator characters are given", async () => {
    hasPermissionForAuth.mockResolvedValue(true)
    findMany.mockResolvedValue([])
    const { GET } = await import("@/app/api/search/messages/route")

    const response = await GET(
      new NextRequest(`http://localhost:3000/api/search/messages?q=${encodeURIComponent("&|!")}`),
    )

    expect(response.status).toBe(200)
    expect(findMany).toHaveBeenCalledTimes(1)
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          text: { contains: "&|!", mode: "insensitive" },
        }),
      }),
    )
  })
})
