import { beforeEach, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({ findMany: vi.fn(), canManage: vi.fn() }))

vi.mock("@/lib/server/auth", () => ({
  getAuth: async () => ({ workspace: { id: "ws-1" }, user: { id: "user-1" }, membership: { role: "operator" } }),
}))
vi.mock("@/lib/server/db", () => ({ prisma: { channelAccount: { findMany: mocks.findMany } } }))
vi.mock("@/lib/server/permissions", () => ({ hasIntegrationSettingsAccessForAuth: mocks.canManage }))

import { GET } from "@/app/api/integrations/all-status/route"

const failedAccounts = async () =>
  (await (await GET(new NextRequest("http://localhost/api/integrations/all-status"))).json()).failed

beforeEach(() => {
  vi.clearAllMocks()
  mocks.findMany.mockResolvedValue([
    { id: "ok", name: "WhatsApp", provider: "whatsapp", status: "active" },
    { id: "bad", name: "Telegram", provider: "telegram", status: "error" },
  ])
})

it("reports every failed channel to somebody who may fix integrations", async () => {
  mocks.canManage.mockResolvedValue(true)

  expect(await failedAccounts()).toEqual([{ id: "bad", name: "Telegram", provider: "telegram", status: "error" }])
  expect(mocks.findMany.mock.calls[0][0].where).toEqual({ workspaceId: "ws-1", disconnectedAt: null })
})

it("reports a Utel channel whose saved login was rejected although the channel itself stays connected", async () => {
  mocks.canManage.mockResolvedValue(true)
  mocks.findMany.mockResolvedValue([
    { id: "pbx-bad", name: "Utel", provider: "utel", status: "connected", utelAccount: { status: "error" } },
    { id: "pbx-ok", name: "Utel 2", provider: "utel", status: "connected", utelAccount: { status: "connected" } },
  ])

  expect(await failedAccounts()).toEqual([{ id: "pbx-bad", name: "Utel", provider: "utel", status: "error" }])
})

it("limits other employees to the accounts they own or are linked to", async () => {
  mocks.canManage.mockResolvedValue(false)

  await failedAccounts()

  expect(mocks.findMany.mock.calls[0][0].where).toEqual({
    workspaceId: "ws-1",
    disconnectedAt: null,
    OR: [{ userId: "user-1" }, { members: { some: { userId: "user-1" } } }],
  })
})
