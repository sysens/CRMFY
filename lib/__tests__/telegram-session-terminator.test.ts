import { expect, it, vi } from "vitest"

const { broadcastToUsers } = vi.hoisted(() => ({ broadcastToUsers: vi.fn(async () => {}) }))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    channelAccount: { findFirst: vi.fn(async () => ({ userId: "owner", members: [{ userId: "member" }] })) },
    workspaceMember: { findMany: vi.fn(async () => []) },
  },
}))
vi.mock("@/lib/server/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn() } }))
vi.mock("@/lib/server/monitoring/activity-alerts", () => ({ notifyIntegrationActivity: vi.fn(async () => {}) }))
vi.mock("@/lib/server/notifications", () => ({ createNotifications: vi.fn(async () => {}) }))
vi.mock("@/lib/server/pusher", () => ({ broadcastToUsers }))
vi.mock("@/lib/server/realtime", () => ({ broadcastRealtime: vi.fn() }))

import { handleSessionTerminated } from "@/lib/server/telegram/session/terminator"

it("tells everyone who uses the account, not only those who follow the workspace channel", async () => {
  await handleSessionTerminated({
    channelAccountId: "tg-1",
    workspaceId: "ws-1",
    reason: "session_revoked",
  } as Parameters<typeof handleSessionTerminated>[0])

  expect(broadcastToUsers).toHaveBeenCalledWith(["owner", "member"], "telegram.session_terminated", {
    channelAccountId: "tg-1",
    reason: "session_revoked",
  })
})
