import { NextRequest } from "next/server"
import { beforeEach, expect, it, vi } from "vitest"

const db = vi.hoisted(() => ({
  findFirst: vi.fn(),
  findUnique: vi.fn(async () => null),
  create: vi.fn(async ({ data }: { data: object }) => ({ id: "t-1", ...data })),
  update: vi.fn(async ({ data }: { data: object }) => ({ id: "t-1", ...data })),
}))

vi.mock("@/lib/server/auth", () => ({
  getAuth: vi.fn(async () => ({ user: { id: "u-1" }, workspace: { id: "ws-1" }, membership: { role: "admin" } })),
}))
vi.mock("@/lib/server/csrf", () => ({ validateCsrfToken: vi.fn(async () => ({ valid: true })) }))
vi.mock("@/lib/server/db", () => ({ prisma: { inboxTemplate: db } }))
vi.mock("@/lib/server/permissions", () => ({ hasResourceActionForAuth: vi.fn(async () => true) }))

import { PUT } from "@/app/api/inbox-templates/[id]/route"
import { POST } from "@/app/api/inbox-templates/route"

const request = (method: string, body: object) =>
  new NextRequest("http://localhost/api/inbox-templates", { method, body: JSON.stringify(body) })

beforeEach(() => {
  vi.clearAllMocks()
  db.findFirst.mockResolvedValue(null)
})

it.each([
  [{ name: "a".repeat(101) }, "Nomi 100 ta belgidan oshmasin"],
  [{ shortcut: "a".repeat(33) }, "Qisqartma 32 ta belgidan oshmasin"],
  [{ body: "a".repeat(4097) }, "Matn 4096 ta belgidan oshmasin"],
])("refuses a saved reply that is too long: %#", async (patch, error) => {
  const created = await POST(request("POST", { name: "Salom", body: "Matn", ...patch }))
  expect(created.status).toBe(400)
  expect(await created.json()).toEqual({ error })

  db.findFirst.mockResolvedValueOnce({ id: "t-1", workspaceId: "ws-1", name: "Salom", body: "Matn", shortcut: null })
  const updated = await PUT(request("PUT", patch), { params: Promise.resolve({ id: "t-1" }) })
  expect(updated.status).toBe(400)
  expect(await updated.json()).toEqual({ error })

  expect(db.create).not.toHaveBeenCalled()
  expect(db.update).not.toHaveBeenCalled()
})

it("accepts a saved reply at the limit", async () => {
  const body = { name: "a".repeat(100), shortcut: "a".repeat(32), body: "a".repeat(4096) }

  expect((await POST(request("POST", body))).status).toBeLessThan(300)
  expect(db.create).toHaveBeenCalledTimes(1)
})
