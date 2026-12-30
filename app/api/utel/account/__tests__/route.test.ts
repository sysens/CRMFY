import { NextRequest } from "next/server"
import { beforeEach, expect, it, vi } from "vitest"

const { getAuth, getUtelAccountStatus } = vi.hoisted(() => ({
  getAuth: vi.fn(),
  getUtelAccountStatus: vi.fn(async () => ({ email: "pbx@example.com" })),
}))

vi.mock("@/lib/server/auth", () => ({ getAuth }))
vi.mock("@/lib/server/csrf", () => ({ validateCsrfToken: vi.fn(), isMutatingMethod: () => false }))
vi.mock("@/lib/server/db", () => ({
  prisma: {},
  runWithDbRequestScope: (_scope: unknown, callback: () => Promise<unknown>) => callback(),
}))
vi.mock("@/lib/server/utel/service", () => ({
  getUtelAccountStatus,
  connectUtelAccount: vi.fn(),
  disconnectUtelAccount: vi.fn(),
}))

import { GET, POST } from "@/app/api/utel/account/route"
import { connectUtelAccount } from "@/lib/server/utel/service"

beforeEach(() => vi.clearAllMocks())

it.each([
  ["admin", 200],
  ["manager", 403],
])("lets a workspace %s read the Utel account: %i", async (role, status) => {
  getAuth.mockResolvedValue({
    user: { id: "u-1", isAdmin: true },
    workspace: { id: "ws-1" },
    membership: { role },
  })

  const res = await GET(new NextRequest("http://localhost/api/utel/account"))

  expect(res.status).toBe(status)
  expect(getUtelAccountStatus).toHaveBeenCalledTimes(status === 200 ? 1 : 0)
})

it("tells the admin which field of the connect form is wrong", async () => {
  getAuth.mockResolvedValue({ user: { id: "u-1" }, workspace: { id: "ws-1" }, membership: { role: "admin" } })

  const res = await POST(
    new NextRequest("http://localhost/api/utel/account", {
      method: "POST",
      body: JSON.stringify({ subdomain: "cc999", email: "pbx@example.com", password: "123" }),
    })
  )

  expect(res.status).toBe(400)
  expect((await res.json()).error).toBe("Parol kamida 4 ta belgidan iborat bo'lishi kerak")
  expect(connectUtelAccount).not.toHaveBeenCalled()
})
