import type { Prisma } from "@prisma/client"
import { beforeEach, describe, expect, it, vi } from "vitest"

const queryRaw = vi.hoisted(() => vi.fn(async () => []))

vi.mock("@/lib/server/db", () => ({ prisma: { $queryRaw: queryRaw } }))
vi.mock("@/lib/server/permissions", () => ({ hasPermissionForAuth: vi.fn() }))

import { globalSearch } from "@/lib/server/services/search.service"

const scope = { contacts: true, deals: false, tasks: false, leads: true, navigationIds: [] }

async function likePatterns(query: string) {
  await globalSearch("ws_1", query, 10, scope)
  const [contacts, leads] = queryRaw.mock.calls as unknown as unknown[][]
  return { contacts, leads }
}

describe("globalSearch", () => {
  beforeEach(() => queryRaw.mockClear())

  it("finds a messenger username typed with @, taking '_' literally", async () => {
    const { contacts } = await likePatterns("@ali_v")
    expect((contacts[0] as string[]).join("?")).toContain('ci."username" ILIKE')
    expect(contacts).toContain("%ali\\_v%")
  })

  it("finds contacts and leads by a formatted phone number", async () => {
    const { contacts, leads } = await likePatterns("+998 (90) 123")
    expect(contacts).toContain("%99890123%")
    expect(leads).toContain("%99890123%")
  })

  it("matches any apostrophe without letting the user type wildcards", async () => {
    const { contacts } = await likePatterns("G'ulom 100%")
    expect(contacts).toContain("%G_ulom 100\\%%")
  })

  it("puts the exact name and whole-word matches before prefix matches", async () => {
    const { contacts, leads } = await likePatterns("Nodir Karimov")
    const order = (call: unknown[]) => call.find((value) => String((value as Prisma.Sql)?.sql).includes("rank DESC")) as Prisma.Sql

    expect(order(contacts).sql.replace(/\s+/g, " ").trim()).toBe(
      "(COALESCE(name, '') ILIKE ?) DESC, (to_tsvector('simple', COALESCE(name, '')) @@ plainto_tsquery('simple', ?)) DESC, rank DESC, name, id"
    )
    expect(order(contacts).values).toEqual(["Nodir Karimov", "Nodir Karimov"])
    expect(order(leads).sql).toContain("(COALESCE(name, '') ILIKE ? OR COALESCE(title, '') ILIKE ?) DESC")
  })
})
