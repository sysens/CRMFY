import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { PrismaClientKnownRequestError } from "@prisma/client/runtime/client"

const mocks = vi.hoisted(() => ({ permanentlyDeleteTrashItems: vi.fn(), recordAuditLog: vi.fn() }))

vi.mock("@/lib/server/api-handler", () => ({
  withAuth: (handler: (req: NextRequest, auth: unknown) => Promise<Response>) => (req: NextRequest) =>
    handler(req, {
      user: { id: "user-1", isAdmin: false },
      workspace: { id: "ws-1" },
      member: { role: "admin" },
      membership: { role: "admin" },
    }),
}))
vi.mock("@/lib/server/db", () => ({
  prisma: { $transaction: (run: (tx: unknown) => Promise<unknown>) => run({}) },
}))
vi.mock("@/lib/server/trash", () => ({
  isValidTrashType: () => true,
  permanentlyDeleteTrashItems: mocks.permanentlyDeleteTrashItems,
}))
vi.mock("@/lib/server/audit-logger", () => ({
  AuditAction: { PURGE: "PURGE" },
  recordAuditLog: mocks.recordAuditLog,
}))

async function purge(type: string, itemIds: string[]) {
  const { POST } = await import("@/app/api/admin/trash/purge/route")
  return POST(
    new NextRequest("http://localhost:3000/api/admin/trash/purge", {
      method: "POST",
      body: JSON.stringify({ type, itemIds }),
    })
  )
}

describe("POST /api/admin/trash/purge", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("explains that linked records block the purge", async () => {
    mocks.permanentlyDeleteTrashItems.mockRejectedValue(
      new PrismaClientKnownRequestError("Foreign key constraint violated", { code: "P2003", clientVersion: "test" })
    )

    const response = await purge("contact", ["contact-1"])

    expect(response.status).toBe(409)
    const { error } = await response.json()
    expect(error).toContain("bog'langan yozuvlar")
    // Suhbat, to'lov va hujjat butunlay o'chirilmaydi — ularni o'chirish maslahat berilmasin
    expect(error).toContain("Suhbati, to'lovi yoki hujjati bor element savatchada qoladi")
    expect(mocks.recordAuditLog).not.toHaveBeenCalled()
  })
})
