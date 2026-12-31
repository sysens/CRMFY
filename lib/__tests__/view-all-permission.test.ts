import { beforeEach, describe, expect, it, vi } from "vitest"

const { allowed, membership } = vi.hoisted(() => ({
  allowed: new Set<string>(),
  membership: { role: "custom", customRoleId: "role-1" as string | null },
}))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    workspaceMember: { findUnique: async () => membership },
    customRole: { findFirst: async () => ({ id: "role-1" }) },
    permission: {
      findUnique: async (args: { where: { workspaceId_roleId_resource_action: { resource: string; action: string } } }) => {
        const { resource, action } = args.where.workspaceId_roleId_resource_action
        return { allowed: allowed.has(`${resource}:${action}`) }
      },
    },
  },
}))
vi.mock("@/lib/server/auth", () => ({ getAuth: vi.fn() }))
vi.mock("@/lib/server/csrf", () => ({ validateCsrfToken: vi.fn(), isMutatingMethod: vi.fn() }))
vi.mock("@/lib/server/workspace-settings", () => ({ getWorkspaceSettings: async () => ({ enabledModules: [] }) }))

import type { AuthenticatedContext } from "@/lib/server/api-handler"
import { hasPermissionForAuth } from "@/lib/server/permissions"
import { resolveDashboardAccess } from "@/lib/server/services/dashboard/access"

const auth = {
  user: { id: "user-1" },
  workspace: { id: "ws-1" },
  membership: { role: "custom" },
  member: { role: "custom" },
} as unknown as AuthenticatedContext

describe("'see all records' permission", () => {
  beforeEach(() => allowed.clear())

  it("counts only together with 'see'", async () => {
    allowed.add("deals:view_all").add("tasks:view_all").add("tasks:view")

    expect(await resolveDashboardAccess(auth)).toEqual({
      canViewAllDeals: false,
      canViewAllTasks: true,
      canManageWorkspace: false,
    })
  })

  it("leaves the other permissions as they are", async () => {
    allowed.add("deals:edit_all")
    expect(await hasPermissionForAuth(auth, "deals:edit_all")).toBe(true)
    expect(await hasPermissionForAuth(auth, "deals:view_all")).toBe(false)
  })
})
