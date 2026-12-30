import { beforeEach, describe, expect, it, vi } from "vitest"

const createManyAndReturn = vi.fn()
const sendRealtimeNotification = vi.fn()

vi.mock("@/lib/server/db", () => ({ prisma: { notification: { createManyAndReturn } } }))
vi.mock("@/lib/server/pusher", () => ({ sendRealtimeNotification }))
vi.mock("@/lib/server/logger", () => ({ logger: { warn: vi.fn() } }))

const input = (userId: string) => ({ workspaceId: "ws-1", userId, title: "T", body: "B", type: "info", dedupeKey: "k" })
const row = (userId: string) => ({ ...input(userId), id: `n-${userId}`, link: null, createdAt: new Date() })

describe("createNotifications", () => {
  beforeEach(() => vi.clearAllMocks())

  it("pushes only newly stored rows, each with its database id, to the owner's private channel", async () => {
    // user-2 uchun yozuv allaqachon bor — skipDuplicates uni qaytarmaydi
    createManyAndReturn.mockResolvedValue([row("user-1")])
    const { createNotifications } = await import("@/lib/server/notifications")

    const created = await createNotifications([input("user-1"), input("user-2")])

    expect(created).toHaveLength(1)
    expect(sendRealtimeNotification).toHaveBeenCalledTimes(1)
    expect(sendRealtimeNotification).toHaveBeenCalledWith(
      "ws-1",
      "notification",
      expect.objectContaining({ id: "n-user-1", __rt: expect.objectContaining({ workspaceId: "ws-1" }) }),
      { userId: "user-1" }
    )
  })

  it("keeps the stored notification when the realtime push fails", async () => {
    createManyAndReturn.mockResolvedValue([row("user-1")])
    sendRealtimeNotification.mockRejectedValue(new Error("pusher down"))
    const { createNotifications } = await import("@/lib/server/notifications")

    await expect(createNotifications([input("user-1")])).resolves.toHaveLength(1)
  })
})
