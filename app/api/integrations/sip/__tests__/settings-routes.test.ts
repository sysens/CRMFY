import { NextRequest } from "next/server"
import { beforeEach, expect, it, vi } from "vitest"

const { findMany, create, update } = vi.hoisted(() => ({
  findMany: vi.fn(async (): Promise<object[]> => []),
  create: vi.fn(async ({ data }: { data: object }) => ({ id: "ca-1", createdAt: new Date(0), ...data })),
  update: vi.fn(async ({ data }: { data: object }) => ({ id: "ca-old", createdAt: new Date(0), ...data })),
}))

vi.mock("@/lib/server/auth", () => ({
  getAuth: vi.fn(async () => ({ user: { id: "u-1" }, workspace: { id: "ws-1" }, membership: { role: "admin" } })),
}))
vi.mock("@/lib/server/csrf", () => ({ validateCsrfToken: vi.fn(async () => ({ valid: true })) }))
vi.mock("@/lib/server/crypto", () => ({ encryptSecret: (value: string) => value }))
vi.mock("@/lib/server/db", () => ({ prisma: { channelAccount: { findMany, create, update } } }))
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

beforeEach(() => vi.clearAllMocks())

const connectSipuni = (patch: object) =>
  connect(
    new NextRequest("http://localhost/api/integrations/sip/connect", {
      method: "POST",
      body: JSON.stringify({ ...sipuni, ...patch }),
    })
  )

it.each([
  [{ sipuniSecret: "short" }, "Sipuni secret: kamida 8 ta belgi kiriting"],
  [{ webhookSecret: "short" }, "Webhook secret: kamida 16 ta belgi kiriting"],
  [{ callerId: "1".repeat(81) }, "Caller ID override: 80 ta belgidan oshmasin"],
  [{ phoneNumber: undefined }, "Telefon raqam noto'g'ri"],
  [{ phoneNumber: "abcdef" }, "Telefon raqam noto'g'ri. Masalan: +998901234567"],
  [{ phoneNumber: "abcdef", countryCode: "TR" }, "Telefon raqam noto'g'ri. Masalan: +905321234567"],
  [{ pbxType: "unknown" }, "So'rov ma'lumotlari noto'g'ri"],
])("names the field that stops a telephony connection: %o", async (patch, error) => {
  const res = await connectSipuni(patch)

  expect(res.status).toBe(400)
  expect(await res.json()).toMatchObject({ error })
})

it("saves the number in the international format", async () => {
  expect((await connectSipuni({ phoneNumber: "90 123 45 67" })).status).toBe(200)
  expect(create.mock.calls[0][0].data).toMatchObject({ externalId: "+998901234567" })
})

it("continues the row whose number was saved in another format", async () => {
  findMany.mockResolvedValueOnce([{ id: "ca-old", name: "Qabul", externalId: "998901234567" }])

  expect((await connectSipuni({})).status).toBe(200)
  expect(update).toHaveBeenCalledWith(
    expect.objectContaining({ where: { id: "ca-old" }, data: expect.objectContaining({ externalId: "+998901234567" }) })
  )
  expect(create).not.toHaveBeenCalled()
})

it("lists only numbers that are not disconnected", async () => {
  expect((await status(new NextRequest("http://localhost/api/integrations/sip/status"))).status).toBe(200)
  expect(findMany).toHaveBeenCalledWith(
    expect.objectContaining({ where: { workspaceId: "ws-1", provider: "sip", status: { not: "disconnected" } } })
  )
})
