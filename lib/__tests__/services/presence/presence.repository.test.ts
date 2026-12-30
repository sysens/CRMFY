import { beforeEach, describe, expect, it, vi } from "vitest"

const findMany = vi.hoisted(() => vi.fn())

vi.mock("@/lib/server/db", () => ({ prisma: { workspaceMember: { findMany } } }))

import { listCurrentPresences } from "@/lib/server/services/presence/presence.repository"

const user = (id: string) => ({ id, name: id, email: `${id}@example.com`, avatarUrl: null })

describe("listCurrentPresences", () => {
  beforeEach(() => vi.clearAllMocks())

  it("lists current members, with those who never clocked in as offline", async () => {
    const presence = {
      status: "ONLINE",
      clockedInAt: new Date("2026-04-22T09:00:00.000Z"),
      totalMinutesToday: 15,
      updatedAt: new Date("2026-04-22T10:00:00.000Z"),
    }
    findMany.mockResolvedValue([
      { userId: "u-1", user: { ...user("u-1"), employeePresence: [presence] } },
      { userId: "u-2", user: { ...user("u-2"), employeePresence: [] } },
    ])

    expect(await listCurrentPresences("ws-1", null)).toEqual([
      { userId: "u-1", user: user("u-1"), ...presence },
      {
        userId: "u-2",
        user: user("u-2"),
        status: "OFFLINE",
        clockedInAt: null,
        totalMinutesToday: 0,
        updatedAt: new Date(0),
      },
    ])
  })

  it("reads members and presence of the requested workspace only", async () => {
    findMany.mockResolvedValue([])
    await listCurrentPresences("ws-1", "u-1")

    const query = findMany.mock.calls[0][0]
    expect(query.where).toEqual({ workspaceId: "ws-1", userId: "u-1" })
    expect(query.select.user.select.employeePresence.where).toEqual({ workspaceId: "ws-1" })
  })
})
