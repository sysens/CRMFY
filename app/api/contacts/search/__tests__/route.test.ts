import { beforeEach, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const { count, findMany } = vi.hoisted(() => ({
  count: vi.fn(async () => 120),
  findMany: vi.fn(async () => [{ id: "c1", identities: [] }]),
}))

vi.mock("@/lib/server/auth", () => ({
  getAuth: vi.fn(async () => ({ user: { id: "user-1" }, workspace: { id: "ws-1" }, membership: { role: "admin" } })),
}))
vi.mock("@/lib/server/permissions", () => ({
  hasPermissionForAuth: vi.fn(async () => true),
  hasResourceActionForAuth: vi.fn(async () => true),
}))
vi.mock("@/lib/server/db", () => ({
  prisma: { contact: { count, findMany }, customFieldValue: { findMany: vi.fn(async () => []) } },
}))

import { GET } from "../route"

const search = (query: string) => GET(new NextRequest(`http://localhost:3000/api/contacts/search?${query}`))

beforeEach(() => vi.clearAllMocks())

it("filters contacts with a phone in the database together with the text search", async () => {
  const response = await search("q=ali&hasPhone=true&page=2&limit=50")

  expect(await response.json()).toMatchObject({ contacts: [{ id: "c1" }], total: 120, page: 2, limit: 50 })
  const where = expect.objectContaining({
    OR: expect.any(Array),
    AND: [{ OR: [{ phone: { not: "" } }, { identities: { some: { phone: { not: "" } } } }] }],
  })
  expect(count).toHaveBeenCalledWith({ where })
  expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where, skip: 50, take: 50 }))
})

it("does not require a phone for other pickers", async () => {
  expect(await (await search("limit=20")).json()).toMatchObject({ total: 120, page: 1, limit: 20 })
  expect(count).toHaveBeenCalledWith({ where: expect.not.objectContaining({ AND: expect.anything() }) })
})
