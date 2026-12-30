import { describe, expect, it, vi } from "vitest"

const { userFindMany, createNotifications, roleOf, allowedActions } = vi.hoisted(() => ({
  userFindMany: vi.fn(async () => [{ id: "user-2", memberships: [{ role: "custom" }] }]),
  createNotifications: vi.fn(async (_rows: Array<{ userId: string; link: string | null }>) => undefined),
  roleOf: { "user-2": "sees-own", "user-3": "sees-own", "user-4": "sees-all", "user-5": "no-access" } as Record<string, string>,
  allowedActions: { "sees-own": ["view"], "sees-all": ["view", "view_all"], "no-access": [] } as Record<string, string[]>,
}))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    user: { findMany: userFindMany },
    workspaceMember: {
      findUnique: async (args: { where: { workspaceId_userId: { userId: string } } }) => ({
        role: "custom",
        customRoleId: roleOf[args.where.workspaceId_userId.userId],
      }),
    },
    customRole: { findFirst: async (args: { where: { id: string } }) => ({ id: args.where.id }) },
    permission: {
      findUnique: async (args: { where: { workspaceId_roleId_resource_action: { roleId: string; action: string } } }) => {
        const { roleId, action } = args.where.workspaceId_roleId_resource_action
        return { allowed: allowedActions[roleId].includes(action) }
      },
    },
  },
}))
vi.mock("@/lib/server/auth", () => ({ getAuth: vi.fn() }))
vi.mock("@/lib/server/csrf", () => ({ validateCsrfToken: vi.fn(), isMutatingMethod: vi.fn() }))
vi.mock("@/lib/server/workspace-settings", () => ({ getWorkspaceSettings: async () => ({ enabledModules: ["education"] }) }))
vi.mock("@/lib/server/notifications", () => ({ createNotifications }))

import type { AuthContext } from "@/lib/server/auth"
import { createMentionNotifications } from "@/lib/server/mention-notifications"
import { formatMentions } from "@/lib/shared/mentions"

const auth = {
  user: { id: "user-1", name: "Olim" },
  workspace: { id: "ws-1" },
  membership: { role: "admin" },
} as AuthContext

describe("mentions in contact notes", () => {
  it("links only for employees who can open the record", async () => {
    userFindMany.mockResolvedValueOnce(
      Object.keys(roleOf).map((id) => ({ id, memberships: [{ role: "custom" }] }))
    )
    await createMentionNotifications({
      auth,
      body: "@[Ali](user-2) @[Lola](user-3) @[Vali](user-4) @[Hasan](user-5)",
      entity: { id: "deal-1", ownerId: "user-3" },
      entityTitle: "Bitim",
      entityType: "deal",
      workspaceId: "ws-1",
    })

    const links = createNotifications.mock.calls[0][0].map(({ userId, link }) => [userId, link])
    expect(Object.fromEntries(links)).toEqual({
      "user-2": null,
      "user-3": "/deals?id=deal-1",
      "user-4": "/deals?id=deal-1",
      "user-5": null,
    })
  })

  it("notifies the mentioned employee with a link to the contact", async () => {
    await createMentionNotifications({
      auth,
      body: "@[Ali](user-2) qo'ng'iroq qiling",
      entity: { id: "contact-1", ownerId: "user-2" },
      entityTitle: "Vali",
      entityType: "contact",
      workspaceId: "ws-1",
    })

    expect(createNotifications).toHaveBeenCalledWith([
      expect.objectContaining({
        userId: "user-2",
        link: "/contacts/contact-1",
        body: 'Olim sizni "Vali" kontakt eslatmasida belgiladi.',
      }),
    ])
  })

  it("does not notify again those already mentioned before the edit", async () => {
    createNotifications.mockClear()
    userFindMany.mockClear()
    const edit = (body: string) =>
      createMentionNotifications({
        auth,
        body,
        previousBody: "@[Ali](user-2) hujjatni tekshiring",
        entity: { id: "app-1" },
        entityTitle: "Vali",
        entityType: "application",
        workspaceId: "ws-1",
      })

    await edit("@[Ali](user-2) hujjatni bugun tekshiring")
    expect(createNotifications).not.toHaveBeenCalled()

    await edit("@[Ali](user-2) hujjatni tekshiring, @[Lola](user-3) yordam bering")
    expect(userFindMany).toHaveBeenCalledTimes(1)
    expect(userFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ OR: [{ id: { in: ["user-3"] } }] }) })
    )
  })

  it("shows the name without the internal id", () => {
    expect(formatMentions("@[Ali Valiyev](cmf123) va @[Olim](cmf456) ko'rsin")).toBe("@Ali Valiyev va @Olim ko'rsin")
  })
})
