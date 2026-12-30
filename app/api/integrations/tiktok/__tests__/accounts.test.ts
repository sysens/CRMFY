import crypto from "node:crypto"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

type Row = { id: string; workspaceId: string; userId: string; externalId: string; status: string }
type Where = Record<string, unknown>

const mocks = vi.hoisted(() => ({ rows: [] as Row[], upsert: vi.fn(), update: vi.fn() }))

// Just enough of the Prisma filter language for these routes.
const matches = (row: Row, where: Where) =>
  Object.entries(where).every(([key, expected]) => {
    const value = (row as unknown as Where)[key]
    if (key === "provider") return true
    return expected && typeof expected === "object" ? value !== (expected as { not: unknown }).not : value === expected
  })

vi.mock("@/lib/server/auth", () => ({
  getAuth: async () => ({
    workspace: { id: "ws-1" },
    user: { id: "admin-2" },
    session: { userId: "admin-2" },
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
  },
}))
vi.mock("@/lib/server/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/server/monitoring/activity-alerts", () => ({ notifyIntegrationActivity: vi.fn(async () => {}) }))
vi.mock("@/lib/server/permissions", () => ({ hasIntegrationSettingsAccessForAuth: async () => true }))
vi.mock("@/lib/server/app-url", () => ({ getAppUrlBase: () => "https://crm.test" }))
vi.mock("@/lib/server/tiktok-client", () => ({
  exchangeTikTokAuthCode: async () => ({ open_id: "tt-1" }),
  getTikTokRedirectUri: () => "https://crm.test/callback",
  isTikTokReconnectRequired: () => false,
  toTikTokTokenColumns: () => ({ status: "connected" }),
}))

import { GET as callback } from "@/app/api/integrations/tiktok/callback/route"
import { DELETE, GET as status } from "@/app/api/integrations/tiktok/status/route"

const row = (over: Partial<Row>): Row => ({
  id: "ca-1",
  workspaceId: "ws-1",
  userId: "admin-1",
  externalId: "tt-1",
  status: "connected",
  ...over,
})

async function connect() {
  const payload = { workspaceId: "ws-1", userId: "admin-2" }
  const sig = crypto.createHmac("sha256", "test-secret").update(JSON.stringify(payload)).digest("hex")
  const state = Buffer.from(JSON.stringify({ payload, sig })).toString("base64")
  const response = await callback(
    new NextRequest(`https://crm.test/api/integrations/tiktok/callback?auth_code=c&state=${encodeURIComponent(state)}`)
  )
  return new URL(response.headers.get("location") ?? "").searchParams
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv("TIKTOK_STATE_SECRET", "test-secret")
  mocks.upsert.mockResolvedValue({ id: "ca-new", status: "connected" })
})

afterEach(() => vi.unstubAllEnvs())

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
