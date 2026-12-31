import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import type { ChannelAccount } from "@prisma/client"

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  update: vi.fn(),
  create: vi.fn(),
  listAccounts: vi.fn(),
  deleteAccount: vi.fn(),
  access: vi.fn(async (_auth: unknown, _action: string) => true),
}))

vi.mock("@/lib/server/auth", () => ({
  getAuth: async () => ({ workspace: { id: "ws-1" }, user: { id: "admin-1" }, membership: { role: "admin" } }),
}))
vi.mock("@/lib/server/csrf", () => ({ validateCsrfToken: async () => ({ valid: true }) }))
vi.mock("@/lib/server/crypto", () => ({ decryptSecret: (value: string) => value }))
vi.mock("@/lib/server/db", () => ({
  prisma: { channelAccount: { findFirst: mocks.findFirst, update: mocks.update, create: mocks.create } },
}))
vi.mock("@/lib/server/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/server/monitoring/activity-alerts", () => ({ notifyIntegrationActivity: vi.fn(async () => {}) }))
vi.mock("@/lib/server/permissions", () => ({ hasIntegrationSettingsAccessForAuth: mocks.access }))
vi.mock("@/lib/server/zernio-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/zernio-client")>()),
  listAccounts: mocks.listAccounts,
  deleteAccount: mocks.deleteAccount,
}))

import { finalizeZernioConnection } from "@/app/api/integrations/_lib/zernio-account"
import { DELETE, GET } from "@/app/api/integrations/zernio/status/route"
import { ZernioApiError } from "@/lib/server/zernio-client"

const row = {
  id: "ca-1",
  userId: "admin-1",
  name: "Instagram: my_shop",
  status: "connected",
  externalId: "z-1",
  accessTokenEncrypted: "key",
  createdAt: new Date(0),
  credentials: { zernioApiKey: true, zernioAccountId: "z-1", zernioUsername: "my_shop" },
} as unknown as ChannelAccount

beforeEach(() => vi.clearAllMocks())

describe("GET /api/integrations/zernio/status", () => {
  const getStatus = async () => {
    mocks.findFirst.mockResolvedValue(row)
    const response = await GET(new NextRequest("http://localhost/api/integrations/zernio/status?platform=instagram"))
    const body = await response.json()
    return { status: body.account.status, hasApiKey: body.hasApiKey }
  }

  it.each([
    ["works", [{ _id: "z-1", isActive: true }], "connected"],
    ["is the only one and was removed", [], "error"],
    ["was removed while others stay", [{ _id: "z-2", isActive: true }], "error"],
    ["lost its platform permission", [{ _id: "z-1", isActive: false }], "error"],
    ["has a dead platform token", [{ _id: "z-1", isActive: true, needsReconnection: true }], "error"],
  ])("tells the truth when the account %s", async (_name, accounts, expected) => {
    mocks.listAccounts.mockResolvedValue({ accounts })

    expect(await getStatus()).toEqual({ status: expected, hasApiKey: true })
    // Reading the status never detaches the row from its customers' history.
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it("asks for a new API key when Zernio rejects the stored one", async () => {
    mocks.listAccounts.mockRejectedValue(new ZernioApiError(401, {}, "invalid_credentials"))

    expect(await getStatus()).toEqual({ status: "error", hasApiKey: false })
  })

  it("keeps the stored status when Zernio is temporarily unavailable", async () => {
    mocks.listAccounts.mockRejectedValue(new ZernioApiError(503, {}, "down"))

    expect(await getStatus()).toEqual({ status: "connected", hasApiKey: true })
  })
})

it.each([[row], [null]])("says that a viewer cannot manage the channel: %#", async (account) => {
  mocks.access.mockImplementation(async (_auth, action) => action === "view")
  mocks.findFirst.mockResolvedValue(account)
  mocks.listAccounts.mockResolvedValue({ accounts: [] })

  const response = await GET(new NextRequest("http://localhost/api/integrations/zernio/status?platform=instagram"))
  mocks.access.mockImplementation(async () => true)

  expect(await response.json()).toMatchObject({ canManage: false })
})

describe("DELETE /api/integrations/zernio/status", () => {
  it.each([
    ["keeps the Zernio account that another workspace still uses", { id: "ca-other" }, 0],
    ["removes the account from Zernio when nobody else uses it", null, 1],
  ])("%s", async (_name, otherRow, deletions) => {
    mocks.findFirst.mockImplementation(async ({ where }: { where: { workspaceId: unknown } }) =>
      where.workspaceId === "ws-1" ? row : otherRow
    )

    const response = await DELETE(
      new NextRequest("http://localhost/api/integrations/zernio/status?platform=instagram", { method: "DELETE" })
    )

    expect(response.status).toBe(200)
    expect(mocks.deleteAccount).toHaveBeenCalledTimes(deletions)
    expect(mocks.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          workspaceId: { not: "ws-1" },
          credentials: { path: ["zernioAccountId"], equals: "z-1" },
        }),
      })
    )
    expect(mocks.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "ca-1" }, data: expect.objectContaining({ status: "disconnected" }) })
    )
  })
})

describe("finalizeZernioConnection", () => {
  const finalize = (connected: { _id: string; username: string }) => {
    // No row has the new external id yet; softDisconnect looks the old row up by id.
    mocks.findFirst.mockImplementation(async ({ where }: { where: { id?: string } }) => (where.id ? row : null))
    mocks.create.mockImplementation(async ({ data }: { data: object }) => ({ id: "ca-2", ...data }))
    mocks.update.mockImplementation(async ({ where, data }: { where: { id: string }; data: object }) => ({ ...where, ...data }))
    return finalizeZernioConnection({
      workspaceId: "ws-1",
      provider: "instagram",
      platform: "instagram",
      setupAccount: row,
      connected,
    })
  }

  it("gives a different account its own row", async () => {
    expect(await finalize({ _id: "z-2", username: "other_shop" })).toMatchObject({ ok: true, account: { id: "ca-2" } })
    expect(mocks.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "ca-1" }, data: expect.objectContaining({ status: "disconnected" }) })
    )
  })

  it("keeps the history when the same account comes back with a new Zernio id", async () => {
    expect(await finalize({ _id: "z-9", username: "my_shop" })).toMatchObject({
      ok: true,
      account: { id: "ca-1", externalId: "z-9", status: "connected" },
    })
    expect(mocks.create).not.toHaveBeenCalled()
  })
})
