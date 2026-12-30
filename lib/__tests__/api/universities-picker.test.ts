import { NextRequest } from "next/server"
import { beforeEach, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ allowed: new Set<string>(), findFirst: vi.fn() }))

vi.mock("@/lib/server/api-handler", () => ({
  withAuth: (handler: (...args: unknown[]) => Promise<Response>) => (req: NextRequest, params?: unknown) =>
    handler(req, { user: { id: "user-1" }, workspace: { id: "ws-1" }, membership: { role: "custom" } }, params),
}))
vi.mock("@/lib/server/permissions", () => ({
  hasResourceActionForAuth: async (_auth: unknown, resource: string, action: string) =>
    mocks.allowed.has(`${resource}:${action}`),
  hasAnyResourceActionForAuth: async (_auth: unknown, checks: { resource: string; action: string }[]) =>
    checks.some((check) => mocks.allowed.has(`${check.resource}:${check.action}`)),
}))
vi.mock("@/lib/server/cache/workspace-cache", () => ({
  invalidateUniversitiesCache: vi.fn(),
  getCachedUniversities: vi.fn(async () => [{ id: "uni-1", name: "Audit University", description: "ichki izoh" }]),
}))
vi.mock("@/lib/server/db", () => ({ prisma: { university: { findFirst: mocks.findFirst } } }))

import { GET as getOne } from "@/app/api/universities/[id]/route"
import { GET as getList } from "@/app/api/universities/route"

type Handler = (req: NextRequest, params?: { id: string }) => Promise<Response>
const call = (handler: unknown, params?: { id: string }) =>
  (handler as Handler)(new NextRequest("http://localhost/api/universities?includeInactive=true"), params)

beforeEach(() => {
  mocks.allowed.clear()
  mocks.findFirst.mockReset().mockResolvedValue({ id: "uni-1", name: "Audit University", faculties: [], programs: [] })
})

it("lid tahrirlaydigan xodim katalog huquqisiz ham tanlov uchun faqat nomlarni oladi", async () => {
  mocks.allowed.add("leads:edit")

  const list = await call(getList)
  expect(await list.json()).toEqual({ universities: [{ id: "uni-1", name: "Audit University" }] })

  const one = await call(getOne, { id: "uni-1" })
  expect(one.status).toBe(200)
  expect(mocks.findFirst.mock.calls[0][0].where).toEqual({ id: "uni-1", workspaceId: "ws-1" })
  expect(Object.keys(mocks.findFirst.mock.calls[0][0].select)).toEqual(["id", "name", "faculties", "programs"])
})

it("lid, bitim va kontakt huquqi ham bo'lmasa rad etadi", async () => {
  mocks.allowed.add("tasks:view")

  expect((await call(getList)).status).toBe(403)
  expect((await call(getOne, { id: "uni-1" })).status).toBe(403)
})
