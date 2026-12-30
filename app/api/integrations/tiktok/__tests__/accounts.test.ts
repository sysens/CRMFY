import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

type Row = { id: string; workspaceId: string; userId: string; externalId: string; status: string }
type Where = Record<string, unknown>

const mocks = vi.hoisted(() => ({
  rows: [] as Row[],
  upsert: vi.fn(),
  update: vi.fn(),
  findMember: vi.fn(),
  exchangeCode: vi.fn(),
}))

// Just enough of the Prisma filter language for these routes.
const matches = (row: Row, where: Where) =>
  Object.entries(where).every(([key, expected]) => {
    const value = (row as unknown as Where)[key]
    if (key === "provider") return true
    return expected && typeof expected === "object" ? value !== (expected as { not: unknown }).not : value === expected
  })

vi.mock("@/lib/server/auth", () => ({
  shouldUseSecureCookies: () => true,
  getAuth: async () => ({
    workspace: { id: "ws-1" },
    user: { id: "admin-2" },
    session: { workspaceId: "ws-1", userId: "admin-2" },
    membership: { role: "admin" },
  }),
}))
vi.mock("@/lib/server/csrf", () => ({ validateCsrfToken: async () => ({ valid: true }) }))
vi.mock("@/lib/server/db", () => ({
  prisma: {
    channelAccount: {
      findFirst: async ({ where }: { where: Where }) => mocks.rows.find((row) => matches(row, where)) ?? null,
      findMany: async ({ where }: { where: Where }) => mocks.rows.filter((row) => matches(row, where)),
      upsert: mocks.upsert,
      update: mocks.update,
    },
    channelAccountMember: { upsert: vi.fn() },
    workspaceMember: { findUnique: mocks.findMember },
  },
}))
vi.mock("@/lib/server/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/server/monitoring/activity-alerts", () => ({ notifyIntegrationActivity: vi.fn(async () => {}) }))
vi.mock("@/lib/server/permissions", () => ({ hasIntegrationSettingsAccessForAuth: async () => true }))
vi.mock("@/lib/server/app-url", () => ({ getAppUrlBase: () => "https://crm.test" }))
vi.mock("@/lib/server/tiktok-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/tiktok-client")>()),
  exchangeTikTokAuthCode: mocks.exchangeCode,
  isTikTokReconnectRequired: () => false,
  toTikTokTokenColumns: () => ({ status: "connected" }),
}))

import { GET as callback } from "@/app/api/integrations/tiktok/callback/route"
import { GET as start } from "@/app/api/integrations/tiktok/connect/route"
import { DELETE, GET as status } from "@/app/api/integrations/tiktok/status/route"
import { logger } from "@/lib/server/logger"

const row = (over: Partial<Row>): Row => ({
  id: "ca-1",
  workspaceId: "ws-1",
  userId: "admin-1",
  externalId: "tt-1",
  status: "connected",
  ...over,
})

async function openTikTok() {
  const response = await start(new NextRequest("https://crm.test/api/integrations/tiktok/connect"))
  const state = new URL(response.headers.get("location") ?? "").searchParams.get("state") ?? ""
  return { state, cookie: response.cookies.get("tiktok_oauth") }
}

async function finish(state: string, cookie?: string) {
  const response = await callback(
    new NextRequest(`https://crm.test/api/integrations/tiktok/callback/?auth_code=c&state=${encodeURIComponent(state)}`, {
      headers: cookie ? { cookie: `tiktok_oauth=${cookie}` } : {},
    })
  )
  expect(response.cookies.get("tiktok_oauth")?.value).toBe("")
  return new URL(response.headers.get("location") ?? "").searchParams
}

async function connect() {
  const { state, cookie } = await openTikTok()
  return finish(state, cookie?.value)
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv("TIKTOK_STATE_SECRET", "test-secret")
  vi.stubEnv("TIKTOK_BUSINESS_APP_ID", "app-1")
  vi.stubEnv("TIKTOK_BUSINESS_APP_SECRET", "secret-1")
  mocks.rows = []
  mocks.findMember.mockResolvedValue({ userId: "admin-2" })
  mocks.exchangeCode.mockResolvedValue({ open_id: "tt-1" })
  mocks.upsert.mockResolvedValue({ id: "ca-new", status: "connected" })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

it("shows and disconnects an account that another admin connected", async () => {
  mocks.rows = [row({}), row({ id: "foreign", workspaceId: "ws-2" })]

  const listed = await (await status(new NextRequest("http://localhost/api/integrations/tiktok/status"))).json()
  expect(listed.accounts.map((account: Row) => account.id)).toEqual(["ca-1"])

  const remove = (id: string) =>
    DELETE(new NextRequest(`http://localhost/api/integrations/tiktok/status?id=${id}`, { method: "DELETE" }))
  expect((await remove("foreign")).status).toBe(404)
  expect((await remove("ca-1")).status).toBe(200)
  expect(mocks.update).toHaveBeenCalledTimes(1)
})

it("can be connected after another workspace has disconnected it", async () => {
  mocks.rows = [row({ workspaceId: "ws-2", status: "disconnected" })]

  expect((await connect()).get("tiktok")).toBe("success")
  expect(mocks.upsert).toHaveBeenCalledTimes(1)
})

it("is refused while another workspace still uses it, even if this one has an old row", async () => {
  mocks.rows = [row({ status: "disconnected" }), row({ id: "ca-2", workspaceId: "ws-2" })]

  const result = await connect()

  expect(result.get("tiktok")).toBe("error")
  expect(result.get("message")).toContain("boshqa workspace'ga ulangan")
  expect(mocks.upsert).not.toHaveBeenCalled()
})

it("says that permission was not given when the person cancels in TikTok", async () => {
  const response = await callback(
    new NextRequest("https://crm.test/api/integrations/tiktok/callback/?error=access_denied&error_description=denied")
  )

  const result = new URL(response.headers.get("location") ?? "").searchParams
  expect(result.get("tiktok")).toBe("error")
  expect(result.get("message")).toContain("ruxsat berilmadi")
  expect(mocks.exchangeCode).not.toHaveBeenCalled()
})

it("keeps TikTok's own error text in the log only", async () => {
  const failure = new Error("Auth_code is expired or invalid")
  mocks.exchangeCode.mockRejectedValue(failure)

  expect((await connect()).get("message")).toBe("TikTok'ni ulab bo'lmadi. Qaytadan urinib ko'ring")
  expect(logger.error).toHaveBeenCalledWith({ err: failure }, "[tiktok callback error]")

  expect((await finish("not-a-state")).get("message")).toBe("TikTok'ni ulab bo'lmadi. Qaytadan urinib ko'ring")
})

it("sends the browser that opened the link a cookie that survives the way back from TikTok", async () => {
  const { cookie } = await openTikTok()

  expect(cookie).toMatchObject({
    value: expect.stringMatching(/^[a-f0-9]{64}$/),
    path: "/api/integrations/tiktok/callback",
    maxAge: 600,
    httpOnly: true,
    secure: true,
    sameSite: "lax",
  })
})

it.each([
  { name: "a browser that did not open it", cookie: undefined },
  { name: "a browser that opened another link", cookie: "a".repeat(64) },
])("refuses a link finished by $name", async ({ cookie }) => {
  const { state } = await openTikTok()

  expect((await finish(state, cookie)).get("tiktok")).toBe("error")
  expect(mocks.upsert).not.toHaveBeenCalled()
})

it("refuses a link older than ten minutes", async () => {
  vi.useFakeTimers({ now: Date.UTC(2026, 0, 1) })
  const { state, cookie } = await openTikTok()

  vi.advanceTimersByTime(10 * 60_000 + 1)

  expect((await finish(state, cookie?.value)).get("tiktok")).toBe("error")
  expect(mocks.upsert).not.toHaveBeenCalled()
})

it("refuses someone who has left the workspace in the meantime", async () => {
  mocks.findMember.mockResolvedValue(null)

  expect((await connect()).get("tiktok")).toBe("error")
  expect(mocks.findMember).toHaveBeenCalledWith(
    expect.objectContaining({ where: { workspaceId_userId: { workspaceId: "ws-1", userId: "admin-2" } } })
  )
  expect(mocks.upsert).not.toHaveBeenCalled()
})
