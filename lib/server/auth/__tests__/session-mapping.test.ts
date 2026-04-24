import { describe, expect, it } from "vitest"

import type { CachedSession } from "@/lib/server/auth/redis-session"
import { cachedToAuthContext } from "@/lib/server/auth/session-mapping"

describe("cachedToAuthContext", () => {
  it("preserves cached createdAt metadata for user and workspace", () => {
    const cachedSession: CachedSession = {
      session: {
        id: "sid_1",
        userId: "user_1",
        workspaceId: "ws_1",
        ipAddress: "127.0.0.1",
        userAgent: "vitest",
        createdAt: "2026-03-10T12:00:00.000Z",
        expiresAt: "2026-03-11T12:00:00.000Z",
        rotatedAt: "2026-03-10T12:00:00.000Z",
      },
      user: {
        id: "user_1",
        email: "user@example.com",
        name: "User",
        avatarUrl: null,
        isAdmin: false,
        createdAt: "2025-01-01T08:00:00.000Z",
      },
      workspace: {
        id: "ws_1",
        name: "Workspace",
        hasBranches: false,
        structureMode: "FLAT",
        autoAssignLeads: false,
        createdAt: "2024-02-02T09:30:00.000Z",
      },
      membership: {
        workspaceId: "ws_1",
        userId: "user_1",
        role: "custom",
        branchId: null,
        customRoleId: null,
        customRoleName: null,
      },
    }

    const auth = cachedToAuthContext(cachedSession)

    expect(auth.user.createdAt.toISOString()).toBe("2025-01-01T08:00:00.000Z")
    expect(auth.workspace?.createdAt.toISOString()).toBe("2024-02-02T09:30:00.000Z")
  })
})
