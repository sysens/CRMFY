import { NextRequest } from "next/server"
import { beforeEach, expect, it, vi } from "vitest"

const { findMany } = vi.hoisted(() => ({ findMany: vi.fn(async () => []) }))

vi.mock("@/lib/server/auth", () => ({
  getAuth: vi.fn(async () => ({ user: { id: "u-1" }, workspace: { id: "ws-1" }, membership: { role: "admin" } })),
}))
vi.mock("@/lib/server/csrf", () => ({ validateCsrfToken: vi.fn(async () => ({ valid: true })) }))
vi.mock("@/lib/server/crypto", () => ({ encryptSecret: (value: string) => value }))
vi.mock("@/lib/server/db", () => ({ prisma: { channelAccount: { findMany } } }))
vi.mock("@/lib/server/permissions", () => ({ hasIntegrationSettingsAccessForAuth: vi.fn(async () => true) }))
vi.mock("@/lib/server/workspace-root-admin", () => ({ isWorkspaceRootAdmin: () => true }))

import { POST as connect } from "@/app/api/integrations/sip/connect/route"
import { GET as status } from "@/app/api/integrations/sip/status/route"

const sipuni = {
  pbxType: "sipuni",
  phoneNumber: "+998901234567",
  sipuniUser: "42",
  sipuniSecret: "long-enough",
  sipnumber: "101",
  webhookSecret: "sixteen-characters",
}

beforeEach(() => findMany.mockClear())

it.each([
  [{ sipuniSecret: "short" }, "Sipuni secret: kamida 8 ta belgi kiriting"],
  [{ webhookSecret: "short" }, "Webhook secret: kamida 16 ta belgi kiriting"],
  [{ callerId: "1".repeat(81) }, "Caller ID override: 80 ta belgidan oshmasin"],
  [{ phoneNumber: undefined }, "Telefon raqam noto'g'ri"],
  [{ pbxType: "unknown" }, "So'rov ma'lumotlari noto'g'ri"],
])("names the field that stops a telephony connection: %o", async (patch, error) => {
  const res = await connect(
    new NextRequest("http://localhost/api/integrations/sip/connect", {
      method: "POST",
      body: JSON.stringify({ ...sipuni, ...patch }),
    })
  )

  expect(res.status).toBe(400)
  expect(await res.json()).toMatchObject({ error })
})

it("lists only numbers that are not disconnected", async () => {
  expect((await status(new NextRequest("http://localhost/api/integrations/sip/status"))).status).toBe(200)
  expect(findMany).toHaveBeenCalledWith(
    expect.objectContaining({ where: { workspaceId: "ws-1", provider: "sip", status: { not: "disconnected" } } })
  )
})
