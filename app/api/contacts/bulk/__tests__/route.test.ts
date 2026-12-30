import { expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const { tx, findMany } = vi.hoisted(() => ({
  tx: {
    contact: { updateMany: vi.fn(async () => ({ count: 2 })) },
    timelineEvent: { createMany: vi.fn() },
  },
  findMany: vi.fn(),
}))

vi.mock("@/lib/server/permissions", () => ({
  checkPermission: vi.fn(async () => ({ auth: { user: { id: "user-1" }, workspace: { id: "ws-1" } } })),
}))
vi.mock("@/lib/server/audit-logger", () => ({ AuditAction: {}, createAuditLog: vi.fn() }))
vi.mock("@/lib/server/db/cache", () => ({ invalidateEntityCache: vi.fn() }))
vi.mock("@/lib/server/db", () => ({
  prisma: {
    workspaceMember: { findUnique: vi.fn(async () => ({ userId: "user-2" })) },
    contact: { findMany },
    $transaction: (run: (client: typeof tx) => unknown) => run(tx),
  },
}))

import { PATCH } from "../route"

it("records a bulk owner change in the history of the contacts that really changed", async () => {
  findMany.mockResolvedValue([
    { id: "c1", ownerId: "user-1", leadSourceId: null },
    { id: "c2", ownerId: "user-2", leadSourceId: null },
  ])

  const response = await PATCH(
    new NextRequest("http://localhost:3000/api/contacts/bulk", {
      method: "PATCH",
      body: JSON.stringify({ ids: ["c1", "c2", "gone"], ownerId: "user-2" }),
    })
  )

  expect(await response.json()).toEqual({ count: 2 })
  expect(tx.timelineEvent.createMany).toHaveBeenCalledWith({
    data: [
      {
        workspaceId: "ws-1",
        entityType: "contact",
        entityId: "c1",
        type: "contact.updated",
        payloadJson: { fields: ["ownerId"] },
      },
    ],
  })
})
