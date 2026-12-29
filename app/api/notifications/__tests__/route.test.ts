import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const notificationFindMany = vi.fn()
const notificationFindFirst = vi.fn()
const notificationCount = vi.fn()
const notificationUpdateMany = vi.fn()

vi.mock("@/lib/server/auth", () => ({
  getAuth: vi.fn(() =>
    Promise.resolve({
      user: { id: "user-1", email: "u@example.com", name: "User", avatarUrl: null, isAdmin: false, createdAt: new Date() },
      workspace: { id: "ws-1", name: "WS" },
      membership: { workspaceId: "ws-1", userId: "user-1", role: "custom" },
      session: { id: "sess-1" },
    })
  ),
}))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    notification: {
      findMany: notificationFindMany,
      findFirst: notificationFindFirst,
      count: notificationCount,
      updateMany: notificationUpdateMany,
    },
  },
  getIsolatedPrisma: vi.fn(() => ({})),
  runWithDbRequestScope: vi.fn(async (_scope: { workspaceId: string }, fn: () => Promise<unknown>) => fn()),
}))

vi.mock("@/lib/server/csrf", () => ({
  validateCsrfToken: vi.fn(() => Promise.resolve({ valid: true })),
  isMutatingMethod: vi.fn((method: string) => ["POST", "PUT", "PATCH", "DELETE"].includes(method)),
}))

vi.mock("@/lib/server/rate-limit", () => ({
  rateLimit: vi.fn(() => Promise.resolve({ isAllowed: true, retryAfter: 0 })),
  getIP: vi.fn(() => "127.0.0.1"),
  resolveRateLimitOnError: vi.fn((strategy: string) => strategy),
}))

vi.mock("@/lib/server/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

describe("Notifications API", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    notificationCount.mockResolvedValue(2)
    notificationUpdateMany.mockResolvedValue({ count: 1 })
  })

  it("returns the current user's notifications with unread count and a next cursor", async () => {
    notificationFindMany.mockResolvedValue([
      { id: "n-3", title: "A", body: "a", type: "task_created", link: "/tasks?id=1", isRead: false, createdAt: new Date() },
      { id: "n-2", title: "B", body: "b", type: "task_reminder", link: null, isRead: true, createdAt: new Date() },
      { id: "n-1", title: "C", body: "c", type: "mention", link: null, isRead: true, createdAt: new Date() },
    ])

    const { GET } = await import("@/app/api/notifications/route")
    const response = await GET(new NextRequest("http://localhost:3000/api/notifications?limit=2"))
    const data = await response.json()

    expect(response.status).toBe(200)
    expect(notificationFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { workspaceId: "ws-1", userId: "user-1" },
        take: 3,
      })
    )
    expect(data.notifications).toHaveLength(2)
    expect(data.unreadCount).toBe(2)
    expect(data.nextCursor).toBe("n-2")
  })

  it("rejects a cursor that does not belong to the user", async () => {
    notificationFindFirst.mockResolvedValue(null)

    const { GET } = await import("@/app/api/notifications/route")
    const response = await GET(new NextRequest("http://localhost:3000/api/notifications?cursor=foreign"))

    expect(response.status).toBe(400)
    expect(notificationFindMany).not.toHaveBeenCalled()
  })

  it("marks selected notifications as read only for the current user", async () => {
    const { PATCH } = await import("@/app/api/notifications/route")
    const response = await PATCH(
      new NextRequest("http://localhost:3000/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": "token" },
        body: JSON.stringify({ ids: ["n-3"] }),
      })
    )

    expect(response.status).toBe(200)
    expect(notificationUpdateMany).toHaveBeenCalledWith({
      where: { workspaceId: "ws-1", userId: "user-1", isRead: false, id: { in: ["n-3"] } },
      data: { isRead: true },
    })
    await expect(response.json()).resolves.toEqual({ updated: 1, unreadCount: 2 })
  })

  it("requires ids or all", async () => {
    const { PATCH } = await import("@/app/api/notifications/route")
    const response = await PATCH(
      new NextRequest("http://localhost:3000/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": "token" },
        body: JSON.stringify({}),
      })
    )

    expect(response.status).toBe(400)
    expect(notificationUpdateMany).not.toHaveBeenCalled()
  })
})
